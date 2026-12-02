# Emergency Shopping & Rider Earnings Protection Policy

Status: Product policy draft for implementation. This document does not mean the service is live or that fees are currently configured.

## Purpose

Protect a delivery provider's time, work and approved out-of-pocket purchases when a customer cancels, refuses goods, or does not complete handover. The customer must see and agree to every applicable fee before the work that creates that fee begins.

## Customer price disclosure

Before placing an order, show the configured delivery fee and shopping service fee. If the market uses a cancellation or visit fee, show its amount and the exact event that triggers it. Do not display an unconfigured amount as zero or invent a fee.

After a Rider accepts, provide the estimated arrival time and explain that product prices are estimates until checked at the shop.

## Purchase approval and money safety

1. Rider contacts the customer using the normal SIM call after assignment; no in-app chat/call and no call recording.
2. At the shop, Rider confirms availability, quantity, substitutions and actual price.
3. Rider must receive the customer's explicit approval of the final basket and total before buying.
4. Prefer collecting/pre-authorizing the product amount from the customer before purchase. If a Rider-funded purchase is ever supported, it must have an approved spending limit and recorded customer authorization. Never silently require a Rider to finance an order.
5. No unapproved substitute, price increase or extra fee may be charged.

## Cancellation and refusal stages

- **Before Rider reaches the shop / visit point:** no Rider work fee is due under the default policy. A separately configured cancellation fee may apply only if it was disclosed before order placement and accepted by the customer.
- **After Rider reaches the shop / visit point:** the customer owes the disclosed visit fee. This compensates the Rider's travel and waiting time.
- **After customer-approved purchase:** the customer owes the approved product cost and the disclosed earned work/service fee. A later refusal to receive the goods does not erase the Rider's earned work fee or approved product cost.
- **Customer refuses handover:** the Rider's earned visit/work fee remains payable. Product cost handling must follow the approved purchase authorization and refund/return evidence; do not charge more than the approved amount or any amount already refunded by the seller.

## Settlement and evidence

- Store each order's fee configuration/version, customer consent, stage timestamps, approved basket and price, receipt evidence where available, cancellation/refusal reason, and settlement ledger entries.
- Show Rider earnings and customer charges as separate, itemized lines in Admin reporting.
- Prevent duplicate visit/work-fee charges on retries.
- Give Support a dispute review path using order events and receipts. Do not rely on recorded calls.
- BLAZING-WAY must not silently absorb the Rider's earned wage as a platform expense; the customer is responsible for disclosed, consented fees. Any exception or goodwill payment requires a separately approved policy and ledger entry.

## Configuration and enforcement requirements

- Super Admin controls country/service-specific fee amounts and trigger rules. Service Admins cannot alter these values unless explicitly authorized.
- Store money as integer minor units plus ISO currency code; never mix currencies.
- Enforce fees and consent in trusted backend transactions, not only in the browser.
- Use idempotency keys / transaction guards to prevent duplicate charges and payouts.
- Do not let the Rider mark a purchase approved merely by changing client-side state.
- If payment authorization, fee configuration, evidence or backend settlement is unavailable, block purchase/settlement and clearly tell both parties the service is not yet available.

## Current implementation status

The Emergency Service and Unified Rider pages are prototypes. They do not create live emergency orders, collect payment, perform dispatch, record consent, or settle Rider wages. This policy must be implemented with trusted backend logic, Firestore rules, Admin configuration and tests before the service is advertised as operational.
