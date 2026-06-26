# Infrastructure Optimization Plan — Market Launch

> Analysis of current Terraform infrastructure and scaling strategy for market launch.
> Target: ECS Fargate deployment on AWS `ap-south-1` (Mumbai).

---

## 1. Current Infrastructure Snapshot

| Resource | Production Config | Scaling Behavior |
|----------|------------------|------------------|
| **ECS App (Fargate)** | 0.5 vCPU / 1 GB RAM | Auto-scales 2–10 tasks (CPU > 70%, Memory > 80%) |
| **ECS Redis (Fargate)** | 0.25 vCPU / 512 MB, `maxmemory 256mb`, policy `noeviction` | **No auto-scaling** (fixed 1 task) |
| **ALB** | Single ALB, HTTPS + HTTP→HTTPS redirect | Scales automatically (AWS-managed) |
| **NAT Gateways** | 2 (one per AZ) | Fixed cost, throughput scales automatically |
| **Database** | Supabase (external, via `DATABASE_URL`) | Depends on Supabase plan |
| **SES Email** | Config set + SNS event tracking (delivery/bounce/complaint) | Subject to SES sending limits |
| **VPC** | `/16` CIDR, 2 AZs, public + private subnets | Fixed |
| **CloudWatch Logs** | 14-day retention | Grows with traffic |
| **ECR** | 2 repositories (app, redis), lifecycle keeps last 10 prod images | Negligible growth |

**Source files:**
- `terraform/locals.tf` — environment sizing
- `terraform/task_definitions.tf` — container specs
- `terraform/ecs_services.tf` — auto-scaling policies
- `terraform/load_balancer.tf` — ALB config
- `terraform/main.tf` — VPC/NAT/subnets
- `terraform/ses-email-tracking.tf` — SES + SNS

---

## 2. What Grows With Users & Traffic

### 2.1 Cost Scaling (proportional to usage)

| Component | Scaling Model | Risk at Launch |
|-----------|--------------|----------------|
| **ECS App tasks** | 2 → 10 tasks. Each task ≈ $0.02/hr CPU + $0.004/hr RAM. At 10 tasks ≈ $180/mo | **Ceiling of 10 tasks could be too low** for spiky webhook traffic |
| **NAT Gateway data processing** | $0.045/GB processed. Every outbound call (Shopify API, Supabase, SES) goes through NAT | **Hidden cost bomb** — often the largest surprise on AWS bills |
| **ALB** | $0.008/LCU-hour. Scales with connections, bandwidth | Low — cheap unless extreme traffic |
| **CloudWatch Logs** | $0.50/GB ingested. Every request/error logs here | Moderate — linear with traffic |
| **SES Emails** | $0.10/1000 emails + SNS notifications | Low cost, but sending quotas need pre-approval |
| **ECR Storage** | $0.10/GB/month, lifecycle keeps 10 prod images | Negligible |
| **Supabase DB** | Depends on plan — connection pool, storage, bandwidth | **Critical bottleneck** — see 2.2 |

### 2.2 Performance Bottlenecks

#### A. Redis — Single Point of Failure ⚠ HIGH RISK
- 1 Fargate task, 256 MB `maxmemory`, `noeviction` policy
- No auto-scaling, no persistent volume (Fargate = ephemeral storage)
- If Redis fills up, **writes fail** (because of `noeviction`) → app errors
- If the task dies, **all session/cache data is lost**
- No replication, no failover

#### B. Supabase (External DB) ⚠ HIGH RISK
- Every ECS task opens its own DB connection pool
- At 10 tasks with typical Node.js pool size (10), you need **100+ connections**
- Supabase Free/Pro tiers have lower direct connection limits
- Will be the first thing to fail under load

#### C. App Container Size ⚠ MEDIUM RISK
- 0.5 vCPU / 1 GB RAM is tight for a Node.js Remix app handling:
  - Webhook processing
  - Shopify Admin API calls
  - Portal SSR requests
  - Background work
- Single webhook storm (bulk order creation) could starve the container
- Auto-scaling helps, but Fargate scale-up latency is 2–3 minutes — during that window, existing tasks may be degraded

#### D. Single Region (ap-south-1) ⚠ LOW/HIGH RISK
- All traffic routes to Mumbai
- India merchants: fine
- Global merchants: 200–400ms+ latency for US/EU

---

## 3. Optimization Plan (Phased)

### Phase 1 — Pre-Launch (Do Before Traffic Hits)

#### 1. Upgrade App Task Size
**File:** `terraform/locals.tf` (production block)
```hcl
app_cpu    = 1024   # was 512
app_memory = 2048   # was 1024
```
**Why:** Node.js is single-threaded but memory-hungry. 1 GB is tight when handling concurrent webhooks + API calls + SSR. Gives headroom before auto-scaling kicks in.

#### 2. Switch Redis from Fargate to ElastiCache
**Biggest infrastructure risk.** Replace the Fargate Redis with managed ElastiCache:
- `cache.t4g.micro` (~$10/mo) for launch
- Scales to `cache.t4g.small` (~$20/mo)
- Benefits: persistence, automatic failover, monitoring, no data loss on restarts
- Current `noeviction` policy means writes **fail** when memory is full → app crashes

#### 3. Raise Auto-Scaling Max + Add Request-Based Scaling
**File:** `terraform/locals.tf`
```hcl
max_capacity = 20   # was 10
```

**File:** `terraform/ecs_services.tf` — add request-count scaling policy:
```hcl
resource "aws_appautoscaling_policy" "ecs_policy_requests" {
  name               = "${var.project_name}-${local.environment}-request-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs_target.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs_target.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs_target.service_namespace

  target_tracking_scaling_policy_configuration {
    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${aws_lb.main.arn_suffix}/${aws_lb_target_group.app.arn_suffix}"
    }
    target_value = 500  # requests per target per minute
  }
}
```
**Why:** CPU/memory scaling is reactive and slow. Request-count scaling catches traffic spikes before containers are overloaded.

#### 4. Verify & Size Supabase Plan
- Confirm connection pool limit
- With 2–20 ECS tasks × Node.js pool (~10 connections each) → need **200+ pooled connections**
- If on Free/Pro, upgrade to Team or enable `pgbouncer` via Supabase dashboard
- Turn on query-level observability (slow query logs)

#### 5. SES Production Access
- If still in SES Sandbox: request production access NOW
- Sandbox limits: verified emails only, 200 emails/day
- Request appropriate daily sending quota based on merchant count projection
- Verify sending domain & DKIM

---

### Phase 2 — Post-Launch (Driven by Metrics)

#### 6. CloudWatch Alarms + Dashboard
Create alarms for:
- ECS CPU > 85% for 5 min
- ECS Memory > 90% for 5 min
- ALB 5XX errors > 10 in 5 min
- ALB target response time p99 > 2s
- Redis memory > 80%
- Healthy host count < 2
- NAT Gateway data processed (for cost alerts)

Build a CloudWatch Dashboard with: ECS task count, CPU/memory, ALB metrics, SES send rate, bounce rate.

#### 7. Reduce NAT Gateway Cost with VPC Endpoints
NAT Gateways process all outbound AWS traffic at $0.045/GB. Add VPC endpoints for high-volume services:
- `com.amazonaws.ap-south-1.ecr.api` (interface)
- `com.amazonaws.ap-south-1.ecr.dkr` (interface)
- `com.amazonaws.ap-south-1.logs` (interface)
- `com.amazonaws.ap-south-1.ssm` (interface)
- `com.amazonaws.ap-south-1.s3` (gateway — free)

Each interface endpoint ≈ $7/mo but saves $4.50/100 GB of NAT data. Breaks even quickly at scale.

#### 8. Add CloudFront CDN
Put CloudFront in front of the ALB for:
- Static asset caching (portal JS/CSS bundles)
- Global edge latency reduction
- DDoS protection (AWS Shield Standard — free with CloudFront)
- Reduce ALB load

---

### Phase 3 — Growth (100+ Merchants)

#### 9. Multi-AZ Redis with Replication
If still on Fargate Redis at this point → migrate to ElastiCache with replication group. If already on ElastiCache → enable Multi-AZ.

#### 10. Database Read Replicas
Offload read-heavy portal queries (subscription lookups, timeline reads) from the primary Supabase DB.

#### 11. Background Job Queue
Move to async processing for:
- Webhook handlers (Shopify webhooks currently processed inline)
- Order creation
- Email sending

Split into a separate ECS service consuming SQS, so the main app stays responsive. Webhook storms won't degrade merchant-facing requests.

---

## 4. Key Metrics to Track

| Metric | Source | Alert Threshold |
|--------|--------|-----------------|
| ECS Task Count | CloudWatch ECS | Consistently at `max_capacity` |
| ECS CPU/Memory per task | CloudWatch ECS | > 85% sustained |
| ALB Request Count | CloudWatch ALB | Baseline × 3 |
| ALB 5XX Rate | CloudWatch ALB | > 1% of requests |
| ALB Target Response Time | CloudWatch ALB | p99 > 3s |
| NAT Gateway BytesOut | CloudWatch VPC | Track cost growth |
| DB Connection Count | Supabase Dashboard | > 80% of pool limit |
| Redis Memory Used | ElastiCache / app logs | > 80% of `maxmemory` |
| SES Send Rate | CloudWatch SES | Approaching daily quota |
| SES Bounce Rate | SNS bounce topic | > 5% (affects SES reputation) |
| SES Complaint Rate | SNS complaint topic | > 0.1% |

---

## 5. Monthly Cost Estimates

| Scenario | Est. Monthly Cost (USD) |
|----------|------------------------|
| **Current** (2 tasks, low traffic) | ~$80–120 (NAT Gateways alone ≈ $65) |
| **Launch** (3–5 tasks, 50 merchants) | ~$150–250 |
| **Growth** (5–10 tasks, 200 merchants) | ~$300–500 |
| **Scale** (10–20 tasks, 500+ merchants) | ~$600–1200 |

**Fixed costs today:** NAT Gateways (2 × ~$32.50/mo = $65) — the single largest fixed cost. VPC endpoints become the #1 cost optimization at any scale.

---

## 6. Immediate Action Items (Recommended Order)

1. **ElastiCache migration** — removes Redis SPOF and data-loss risk
2. **Upgrade app task size** (1 vCPU / 2 GB) — protects against webhook storms
3. **Add request-count auto-scaling + raise max to 20** — catches spikes faster
4. **Verify Supabase connection pool capacity** — prevents first-to-break failure
5. **SES production access + quota request** — unblocks email delivery
6. **CloudWatch alarms + dashboard** — gives visibility from day 1
7. **VPC endpoints** — cost optimization once NAT data grows
8. **CloudFront** — latency + DDoS protection once traffic grows

Items 1–5 should land **before** launch. Items 6–8 can be driven by post-launch metrics.
