// app/routes/app.jobs.tsx
import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import {
  Page,
  Card,
  DataTable,
  Badge,
  Button,
  Text,
  BlockStack,
  InlineStack,
  TextField,
  Select,
  DatePicker,
  Popover,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { useState, useCallback, useMemo } from "react";
import { db } from "../db.server";
import { subscriptionDetailsTable, bundleDetailsTable, scheduledJobsTable } from "../../drizzle/schema";
import { eq, or, and, like, desc, gte, lte } from "drizzle-orm";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  try {
    // Fetch all jobs for this shop from database
    const allJobs = await db
      .select()
      .from(scheduledJobsTable)
      .where(eq(scheduledJobsTable.shop, shop))
      .orderBy(desc(scheduledJobsTable.created_at))
      .limit(500); // Get last 500 jobs

    // Separate jobs by status
    const pending = allJobs.filter(j => j.status === 'pending');
    const active = allJobs.filter(j => j.status === 'active');
    const completed = allJobs.filter(j => j.status === 'completed').slice(0, 100);
    const failed = allJobs.filter(j => j.status === 'failed').slice(0, 100);
    const rescheduled = allJobs.filter(j => j.status === 'rescheduled');
    const cancelled = allJobs.filter(j => j.status === 'cancelled');

    // Calculate job counts
    const jobCounts = {
      waiting: pending.length,
      active: active.length,
      delayed: pending.length, // "delayed" is same as "pending" for scheduled jobs
      completed: completed.length,
      failed: failed.length,
      rescheduled: rescheduled.length,
      cancelled: cancelled.length,
    };

    // Fetch customer data based on purchase_option
    const customerMap = new Map();

    // Group jobs by purchase_option to know which table to query
    const subscriptionJobs = allJobs.filter((j: any) => j.purchase_option === 'subscription');
    const bundleJobs = allJobs.filter((j: any) => j.purchase_option === 'bundle');

    const subscriptionIds = [...new Set(subscriptionJobs.map((j: any) => j.subscription_id).filter(Boolean))];
    const bundleIds = [...new Set(bundleJobs.map((j: any) => j.subscription_id).filter(Boolean))];

    // Fetch from subscription_details only for subscription jobs
    if (subscriptionIds.length > 0) {
      const subscriptions = await db
        .select()
        .from(subscriptionDetailsTable)
        .where(or(...subscriptionIds.map(id => eq(subscriptionDetailsTable.id, id))));

      subscriptions.forEach((sub) => {
        customerMap.set(`subscription-${sub.id}`, {
          customerName: sub.customer || "Unknown",
          customerEmail: sub.customerEmail || "N/A",
        });
      });
    }

    // Fetch from bundle_details only for bundle jobs
    if (bundleIds.length > 0) {
      const bundles = await db
        .select()
        .from(bundleDetailsTable)
        .where(or(...bundleIds.map(id => eq(bundleDetailsTable.id, id))));

      bundles.forEach((bundle) => {
        customerMap.set(`bundle-${bundle.id}`, {
          customerName: bundle.customer || "Unknown",
          customerEmail: bundle.customerEmail || "N/A",
        });
      });
    }

    // Format jobs for display with customer data
    const formatJob = (job: any) => {
      const subscriptionId = job.subscription_id;
      const purchaseOption = job.purchase_option || 'subscription';
      const customerData = subscriptionId ? customerMap.get(`${purchaseOption}-${subscriptionId}`) : null;
      const jobData = job.job_data || {};

      // Map job_type to name format expected by UI
      let jobName = job.job_type;
      if (job.job_type === 'delivery') {
        jobName = 'scheduled-delivery';
      } else if (job.job_type === 'payg_email') {
        jobName = 'pay-as-you-go-email';
      } else if (job.job_type === 'payg_reminder') {
        jobName = 'pay-as-you-go-reminder';
      } else if (job.job_type === 'pause_check') {
        jobName = 'pay-as-you-go-pause-check';
      }

      return {
        id: job.job_id,
        name: jobName,
        data: {
          subscriptionId: job.subscription_id,
          subscriptionCode: job.subscription_code,
          orderIndex: job.order_index,
          deliveryIndex: job.order_index, // Same as order_index for compatibility
          delivery_number: job.delivery_number, // Add delivery_number from database
          purchase_option: job.purchase_option,
          deliveryDate: job.delivery_date?.toISOString(),
          customerName: customerData?.customerName || "Unknown",
          customerEmail: customerData?.customerEmail || "N/A",
          ...jobData,
        },
        timestamp: job.created_at ? new Date(job.created_at).getTime() : undefined,
        scheduledAt: job.scheduled_at ? new Date(job.scheduled_at).getTime() : undefined,
        processedOn: job.started_at ? new Date(job.started_at).getTime() : undefined,
        finishedOn: job.completed_at ? new Date(job.completed_at).getTime() : undefined,
        delay: job.scheduled_to_run_at && job.created_at
          ? new Date(job.scheduled_to_run_at).getTime() - new Date(job.created_at).getTime()
          : undefined,
        attempts: job.attempt_number || 0,
        failedReason: job.error_message,
        deliveryDate: job.delivery_date?.toISOString(),
        scheduledToRunAt: job.scheduled_to_run_at?.toISOString(),
        scheduledFor: job.delivery_date?.toISOString() || job.scheduled_to_run_at?.toISOString(),
        timelineEntry: null, // Could be enhanced later if needed
      };
    };

    return json({
      shop,
      jobs: {
        waiting: pending.map(formatJob),
        active: active.map(formatJob),
        delayed: pending.map(formatJob), // Same as waiting for our purposes
        completed: completed.map(formatJob),
        failed: failed.map(formatJob),
      },
      counts: jobCounts,
    });
  } catch (error) {
    console.error("❌ Error fetching jobs:", error);
    return json({
      shop,
      jobs: {
        waiting: [],
        active: [],
        delayed: [],
        completed: [],
        failed: [],
      },
      counts: {},
      error: error.message,
    });
  }
};

export default function JobsPage() {
  const { shop, jobs, counts, error } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const [jobTypeFilter, setJobTypeFilter] = useState("all");

  // Search and filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOption, setSortOption] = useState("created-desc");

  // Date picker state
  const today = new Date();
  const [createdDateRange, setCreatedDateRange] = useState<{
    start: Date;
    end: Date;
  } | null>(null);
  const [scheduledDateRange, setScheduledDateRange] = useState<{
    start: Date;
    end: Date;
  } | null>(null);

  // Date picker month/year state
  const [createdMonth, setCreatedMonth] = useState(today.getMonth());
  const [createdYear, setCreatedYear] = useState(today.getFullYear());
  const [scheduledMonth, setScheduledMonth] = useState(today.getMonth());
  const [scheduledYear, setScheduledYear] = useState(today.getFullYear());

  // Popover state for date pickers
  const [createdPopoverActive, setCreatedPopoverActive] = useState(false);
  const [scheduledPopoverActive, setScheduledPopoverActive] = useState(false);

  const handleViewDetails = useCallback((job: any) => {
    const subscriptionId = job.data?.subscriptionId;
    const timelineIndex = job.data?.orderIndex !== undefined ? job.data.orderIndex : job.data?.deliveryIndex;
    const purchase_option = job.data?.purchase_option || 'subscription';

    if (subscriptionId !== undefined && timelineIndex !== undefined) {
      navigate(`/app/timeline-order-v3/${purchase_option}/${subscriptionId}/${timelineIndex}`);
    }
  }, [navigate]);

  // Helper function to format date range for display
  const formatDateRangeDisplay = (dateRange: { start: Date; end: Date } | null) => {
    if (!dateRange) return "Select date range";
    const startDate = dateRange.start;
    const endDate = dateRange.end;
    const formatDateForRange = (date: Date) => {
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      const year = date.getFullYear();
      return `${month}/${day}/${year}`;
    };
    return `${formatDateForRange(startDate)} - ${formatDateForRange(endDate)}`;
  };

  // Handle created date range change
  const handleCreatedDateChange = useCallback(({ start, end }: { start: Date; end: Date }) => {
    setCreatedDateRange({ start, end });
  }, []);

  // Handle scheduled date range change
  const handleScheduledDateChange = useCallback(({ start, end }: { start: Date; end: Date }) => {
    setScheduledDateRange({ start, end });
  }, []);

  // Format job type name
  const formatJobType = (jobType: string) => {
    switch (jobType) {
      case "scheduled-delivery":
        return "Scheduled Delivery";
      case "pay-as-you-go-email":
        return "Pay As You Go - Invoice";
      case "pay-as-you-go-reminder":
        return "Pay As You Go - 2nd Reminder";
      case "pay-as-you-go-pause-check":
        return "Pay As You Go - Pause Check";
      default:
        return jobType;
    }
  };

  // Format timestamp consistently for server and client
  const formatTimestamp = (timestamp?: number) => {
    if (!timestamp) return "N/A";
    const date = new Date(timestamp);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const year = date.getFullYear();
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${month}/${day}/${year}, ${hours}:${minutes}:${seconds}`;
  };

  // Format date consistently for server and client
  const formatDate = (dateString?: string) => {
    if (!dateString) return "N/A";
    const date = new Date(dateString);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const year = date.getFullYear();
    return `${month}/${day}/${year}`;
  };

  // Format delay
  const formatDelay = (delay?: number) => {
    if (!delay) return "No delay";
    const seconds = Math.floor(delay / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d ${hours % 24}h`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
  };


  // Get badge tone based on job status
  const getStatusBadge = (status: string) => {
    switch (status) {
      case "waiting":
        return <Badge>Waiting</Badge>;
      case "active":
        return <Badge tone="info">Active</Badge>;
      case "delayed":
        return <Badge tone="info">Scheduled</Badge>;
      case "completed":
        return <Badge tone="success">Completed</Badge>;
      case "failed":
        return <Badge tone="critical">Failed</Badge>;
      default:
        return <Badge>{status}</Badge>;
    }
  };

  // Filter function to only show relevant job types
  const filterRelevantJobs = (jobList: any[]) => {
    let filtered = jobList.filter(job =>
      job.name === 'scheduled-delivery' || job.name === 'pay-as-you-go-email'
    );

    // Apply job type filter
    if (jobTypeFilter !== "all") {
      filtered = filtered.filter(job => job.name === jobTypeFilter);
    }

    return filtered;
  };

  // Prepare all rows - memoized to prevent hydration issues
  const allRows = useMemo(() => {
    // Combine all jobs from all statuses
    let jobList: any[] = [
      ...jobs.waiting.map((j) => ({ ...j, status: "waiting" })),
      ...jobs.active.map((j) => ({ ...j, status: "active" })),
      ...jobs.delayed.map((j) => ({ ...j, status: "delayed" })),
      ...jobs.completed.map((j) => ({ ...j, status: "completed" })),
      ...jobs.failed.map((j) => ({ ...j, status: "failed" })),
    ];

    // Deduplicate by job ID (keep the first occurrence)
    const seenIds = new Set();
    jobList = jobList.filter(job => {
      if (seenIds.has(job.id)) {
        return false;
      }
      seenIds.add(job.id);
      return true;
    });

    // Filter to only show relevant job types
    jobList = filterRelevantJobs(jobList);

    // Apply search filter
    if (searchQuery) {
      jobList = jobList.filter(job => {
        const data = job.data || {};
        const subscriptionCode = (data.subscriptionCode || "").toLowerCase();
        const customerName = (data.customerName || "").toLowerCase();
        const query = searchQuery.toLowerCase();
        return subscriptionCode.includes(query) || customerName.includes(query);
      });
    }

    // Apply date range filters for Created
    if (createdDateRange) {
      const startTime = new Date(createdDateRange.start).setHours(0, 0, 0, 0);
      const endTime = new Date(createdDateRange.end).setHours(23, 59, 59, 999);
      jobList = jobList.filter(job =>
        job.timestamp && job.timestamp >= startTime && job.timestamp <= endTime
      );
    }

    // Apply date range filters for Scheduled At
    if (scheduledDateRange) {
      const startTime = new Date(scheduledDateRange.start).setHours(0, 0, 0, 0);
      const endTime = new Date(scheduledDateRange.end).setHours(23, 59, 59, 999);
      jobList = jobList.filter(job => {
        const scheduledFor = job.scheduledFor;
        if (!scheduledFor) return false;
        const scheduledTime = new Date(scheduledFor).getTime();
        return scheduledTime >= startTime && scheduledTime <= endTime;
      });
    }

    // Apply sorting
    if (sortOption === "created-desc") {
      jobList.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    } else if (sortOption === "created-asc") {
      jobList.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    } else if (sortOption === "scheduled-desc") {
      jobList.sort((a, b) => {
        const aTime = a.scheduledFor ? new Date(a.scheduledFor).getTime() : 0;
        const bTime = b.scheduledFor ? new Date(b.scheduledFor).getTime() : 0;
        return bTime - aTime;
      });
    } else if (sortOption === "scheduled-asc") {
      jobList.sort((a, b) => {
        const aTime = a.scheduledFor ? new Date(a.scheduledFor).getTime() : 0;
        const bTime = b.scheduledFor ? new Date(b.scheduledFor).getTime() : 0;
        return aTime - bTime;
      });
    }

    return jobList.map((job) => {
      const data = job.data || {};
      const subscriptionCode = data.subscriptionCode || "N/A";
      const customerName = data.customerName || "Unknown";
      // Use delivery_number from database directly (already correct and matches timeline)
      const deliveryNumber = data.delivery_number !== undefined ? data.delivery_number : "N/A";
      const deliveryDate = job.deliveryDate;
      const scheduledToRunAt = job.scheduledToRunAt;

      return [
        <Text key={`code-${job.id}`} variant="bodyMd" fontWeight="semibold">
          {subscriptionCode}
        </Text>,
        <Text key={`customer-${job.id}`} variant="bodySm">
          {customerName}
        </Text>,
        <Text key={`order-${job.id}`} variant="bodySm">
          #{deliveryNumber}
        </Text>,
        <Text key={`type-${job.id}`} variant="bodySm">
          {formatJobType(job.name)}
        </Text>,
        getStatusBadge(job.status),
        <Text key={`attempts-${job.id}`} variant="bodySm">
          {job.attempts || 0}
        </Text>,
        <Text key={`created-${job.id}`} variant="bodySm">
          {formatTimestamp(job.timestamp)}
        </Text>,
        <Text key={`scheduled-at-${job.id}`} variant="bodySm">
          {formatTimestamp(job.scheduledAt)}
        </Text>,
        <Text key={`delivery-${job.id}`} variant="bodySm">
          {deliveryDate ? formatTimestamp(new Date(deliveryDate).getTime()) : "N/A"}
        </Text>,
        <Text key={`scheduled-${job.id}`} variant="bodySm">
          {scheduledToRunAt ? formatTimestamp(new Date(scheduledToRunAt).getTime()) : "N/A"}
        </Text>,
        <Button
          key={`action-${job.id}`}
          size="slim"
          onClick={() => handleViewDetails(job)}
        >
          View Details
        </Button>,
      ];
    });
  }, [jobs, searchQuery, createdDateRange, scheduledDateRange, sortOption, jobTypeFilter]);


  return (
    <Page
      title="Queue Jobs"
      subtitle={`Monitoring jobs for ${shop}`}
      backAction={{ content: "Dashboard", url: "/app" }}
      primaryAction={{
        content: "Refresh",
        onAction: () => window.location.reload(),
      }}
    >
      <BlockStack gap="400">
        {error && (
          <Card>
            <Text as="p" tone="critical">
              Error loading jobs: {error}
            </Text>
          </Card>
        )}

        {/* Search and Filters */}
        <Card>
          <BlockStack gap="400">
            {/* Search Field - Full Width */}
            <TextField
              label="Search"
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search by subscription code or customer name"
              clearButton
              onClearButtonClick={() => setSearchQuery("")}
              autoComplete="off"
            />

            {/* Filters Row */}
            <div style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr 1fr",
              gap: "16px",
              alignItems: "end"
            }}>
              {/* Sort Dropdown */}
              <Select
                label="Sort By"
                options={[
                  { label: "Created: Newest First", value: "created-desc" },
                  { label: "Created: Oldest First", value: "created-asc" },
                  { label: "Scheduled: Soonest First", value: "scheduled-asc" },
                  { label: "Scheduled: Latest First", value: "scheduled-desc" },
                ]}
                value={sortOption}
                onChange={setSortOption}
              />

              {/* Job Type Filter */}
              <Select
                label="Job Type"
                options={[
                  { label: "All Types", value: "all" },
                  { label: "Scheduled Delivery", value: "scheduled-delivery" },
                  { label: "Pay As You Go Reminder", value: "pay-as-you-go-email" },
                ]}
                value={jobTypeFilter}
                onChange={setJobTypeFilter}
              />

              {/* Created Date Range */}
              <div>
                <Text variant="bodySm" as="p" fontWeight="medium">Created Date</Text>
                <div style={{ marginTop: "4px" }}>
                  <Popover
                    active={createdPopoverActive}
                    activator={
                      <Button
                        onClick={() => setCreatedPopoverActive(!createdPopoverActive)}
                        disclosure={createdPopoverActive ? "up" : "down"}
                        fullWidth
                        textAlign="left"
                      >
                        {formatDateRangeDisplay(createdDateRange)}
                      </Button>
                    }
                    onClose={() => setCreatedPopoverActive(false)}
                  >
                    <div style={{ padding: "16px" }}>
                      <DatePicker
                        month={createdMonth}
                        year={createdYear}
                        onChange={handleCreatedDateChange}
                        onMonthChange={setCreatedMonth}
                        onYearChange={setCreatedYear}
                        selected={createdDateRange || undefined}
                        allowRange
                      />
                      <div style={{ marginTop: "12px", display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                        <Button
                          size="slim"
                          onClick={() => {
                            setCreatedDateRange(null);
                            setCreatedPopoverActive(false);
                          }}
                        >
                          Clear
                        </Button>
                        <Button
                          size="slim"
                          variant="primary"
                          onClick={() => setCreatedPopoverActive(false)}
                        >
                          Done
                        </Button>
                      </div>
                    </div>
                  </Popover>
                </div>
              </div>

              {/* Scheduled Date Range */}
              <div>
                <Text variant="bodySm" as="p" fontWeight="medium">Scheduled Date</Text>
                <div style={{ marginTop: "4px" }}>
                  <Popover
                    active={scheduledPopoverActive}
                    activator={
                      <Button
                        onClick={() => setScheduledPopoverActive(!scheduledPopoverActive)}
                        disclosure={scheduledPopoverActive ? "up" : "down"}
                        fullWidth
                        textAlign="left"
                      >
                        {formatDateRangeDisplay(scheduledDateRange)}
                      </Button>
                    }
                    onClose={() => setScheduledPopoverActive(false)}
                  >
                    <div style={{ padding: "16px" }}>
                      <DatePicker
                        month={scheduledMonth}
                        year={scheduledYear}
                        onChange={handleScheduledDateChange}
                        onMonthChange={setScheduledMonth}
                        onYearChange={setScheduledYear}
                        selected={scheduledDateRange || undefined}
                        allowRange
                      />
                      <div style={{ marginTop: "12px", display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                        <Button
                          size="slim"
                          onClick={() => {
                            setScheduledDateRange(null);
                            setScheduledPopoverActive(false);
                          }}
                        >
                          Clear
                        </Button>
                        <Button
                          size="slim"
                          variant="primary"
                          onClick={() => setScheduledPopoverActive(false)}
                        >
                          Done
                        </Button>
                      </div>
                    </div>
                  </Popover>
                </div>
              </div>
            </div>
          </BlockStack>
        </Card>

        {/* Jobs Table */}
        <Card>
          <BlockStack gap="400">

            {allRows.length === 0 ? (
              <div style={{ padding: "40px", textAlign: "center" }}>
                <Text variant="bodyMd" tone="subdued">
                  No jobs found
                </Text>
              </div>
            ) : (
              <DataTable
                columnContentTypes={[
                  "text",
                  "text",
                  "text",
                  "text",
                  "text",
                  "numeric",
                  "text",
                  "text",
                  "text",
                  "text",
                  "text",
                ]}
                headings={[
                  "Subscription Code",
                  "Customer",
                  "Delivery #",
                  "Job Type",
                  "Status",
                  "Attempts",
                  "Created",
                  "Scheduled At",
                  "Delivery Date",
                  "Scheduled To Run At",
                  "Actions",
                ]}
                rows={allRows}
                footerContent={`Showing ${allRows.length} job${allRows.length !== 1 ? "s" : ""}`}
              />
            )}
          </BlockStack>
        </Card>

        {/* Summary Card */}
        <Card>
          <BlockStack gap="300">
            <Text variant="headingMd">Queue Summary</Text>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                gap: "16px",
              }}
            >
              <div style={{ padding: "12px", background: "#f3f4f6", borderRadius: "6px" }}>
                <Text variant="bodyMd" fontWeight="semibold">
                  Waiting
                </Text>
                <Text variant="headingLg">{counts.waiting || 0}</Text>
              </div>
              <div style={{ padding: "12px", background: "#dbeafe", borderRadius: "6px" }}>
                <Text variant="bodyMd" fontWeight="semibold">
                  Active
                </Text>
                <Text variant="headingLg">{counts.active || 0}</Text>
              </div>
              <div style={{ padding: "12px", background: "#e0e7ff", borderRadius: "6px" }}>
                <Text variant="bodyMd" fontWeight="semibold">
                  Scheduled
                </Text>
                <Text variant="headingLg">{counts.delayed || 0}</Text>
              </div>
              <div style={{ padding: "12px", background: "#d1fae5", borderRadius: "6px" }}>
                <Text variant="bodyMd" fontWeight="semibold">
                  Completed
                </Text>
                <Text variant="headingLg">{counts.completed || 0}</Text>
              </div>
              <div style={{ padding: "12px", background: "#fee2e2", borderRadius: "6px" }}>
                <Text variant="bodyMd" fontWeight="semibold">
                  Failed
                </Text>
                <Text variant="headingLg">{counts.failed || 0}</Text>
              </div>
            </div>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
