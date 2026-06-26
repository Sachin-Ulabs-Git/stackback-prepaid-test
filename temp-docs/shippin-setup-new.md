## Problem with current shipping

1- Too heavily relaint on plan level, global changes in shipping profiles need to be updated everywhere
2- Carrier service and maintaining  aa profile for dummy product is a no go, have tried multiple times
3- Only Sync mode leaves little room for customising shipping, then we are reliant on other apps?
4- Using locating and fetching shipping rates on shopping modules are makin customer journey complex, while most merchants have simple understanding of shipping


## Solutiion

1- Refactor cart transform to return dummy product as line item always, as its set as non shippable product, shopify wont return rates for subscription( Already Done)
2- Then we use the current prepaid pattern to get shipping rates for other modes also, and bake in shipping and tax like we do in prepaid, technically getting full control on charging shipping and tax
3- Make shipping pattetrn global to so that most of the reusable stuff is available in one place, and if any updates make update the central place
4- Bring back Static type prices and free, given nature of subscription orders different most merchants like to keep it seperate, plus there can be granular logic
Objective of Each type
`1- Sync- Merchants with simple shipping rates with no variablity can straight forward set this 
`2- Static- Merchants wiht a complex zipcode based, amount based conditions , and varying rates can use static
`3- Free - Merchant settting free basically customer wont get the shipping fetch problem, they will just have Free shipping written


## What we need to solve for
1- What should be the seperation of concerns, what will be in settings table and what will be plan level
        - Should we keep only Zones on settings table and let user make custom rates with conditons on the plan page
        - Or we let user make custom profiles and rates based on amount state and zip codes, and on plan level we just let them override if they want to?
2- How will we make sure widget does least amount of heavy liftin in fetch, for example metaobject data etc
3- Last is how do we make sure our dependecy on plan level is least

