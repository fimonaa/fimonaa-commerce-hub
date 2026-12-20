# Fimonaa Commerce Hub Implementation Plan

## 1. Purpose and Product Direction

Fimonaa Commerce Hub is an inventory-first, multitenant commerce operations platform designed to help small and growing retail businesses manage inventory, products, orders and sales channels from a centralized system.

**Product vision:** One inventory. Every sales channel. Complete control.

The platform is being developed initially for Fimonaa India, followed by Fimonaa Finland, with the longer-term objective of offering a configurable SaaS solution to independent retailers across fashion, jewellery, home décor and other retail categories.

The primary business objective is to eliminate fragmented inventory management across spreadsheets, online stores, marketplaces and physical retail operations.

Commerce Hub will eventually serve as the authoritative inventory system, maintaining accurate stock records while processing orders originating from multiple sales channels.

The immediate engineering priority is to replace Fimonaa India's existing master SKU Excel workbook with a reliable operational Commerce Hub as soon as safely feasible.

Advanced functionality must be introduced incrementally without unnecessarily delaying this objective.

**Important:** Commerce Hub will become the authoritative inventory system only after an explicitly approved, validated and reconciled production cutover.

Until then, the existing Fimonaa Excel SKU workbook remains the authoritative inventory source.

### 1.1 Core Product Principles

The platform must prioritize:

1. Inventory accuracy and operational reliability.
2. Clear separation between physical, reserved and available stock.
3. Centralized inventory management across sales channels.
4. Fixed channel-specific inventory allocations during initial multichannel production implementation.
5. Configurable safety stock buffers.
6. Transaction-based inventory movements and auditability.
7. Reliable order ingestion and stock reservations.
8. Multiple inventory locations.
9. Tenant isolation and role-based authorization.
10. Reliable synchronization, retries and reconciliation.
11. Simple, intuitive interfaces suitable for nontechnical business users.
12. Extensible architecture for future integrations and SaaS adoption.
13. Industry-independent product and inventory concepts.
14. Incremental delivery of operationally valuable functionality.
15. Reuse of existing architecture and avoidance of unnecessary duplication.

### 1.2 Approved Inventory Strategy

Commerce Hub will become the central inventory authority after production cutover.

Sales channels such as Shopify, Myntra and physical retail locations will remain order-originating systems.

Commerce Hub will receive orders from connected channels, process inventory reservations and stock movements centrally, and synchronize updated inventory availability to other connected channels.

The initial multichannel implementation will use **fixed channel-specific inventory allocations**.

For example, a product variant with four eligible available units may be allocated as follows:

| Sales channel | Allocated quantity |
| ------------- | -----------------: |
| Myntra        |                  3 |
| Shopify       |                  1 |
| Total         |                  4 |

Authorized business users must be able to review and adjust allocations.

The system must prevent allocations from exceeding eligible available inventory and must account for outstanding reservations, safety buffers and unresolved external synchronization operations.

A configurable safety stock buffer will allow businesses to withhold inventory from external channels.

Shared inventory pools and dynamic allocation strategies are future enhancements.

### 1.3 Implementation Status

The current merged implementation includes:

- Authentication and business workspace management.
- Business membership and invitation lifecycle APIs.
- Tenant-scoped dashboard and inventory functionality.
- Product and variant catalogue creation and listing APIs.
- Product and variant editing APIs.
- Tenant-scoped catalogue-to-inventory linking.
- Guarded development and integration-test infrastructure.

The operational inventory adjustment milestone has additionally been implemented and locally verified on the `feature/operational-inventory-adjustments` branch.

This milestone introduces transactional manual inventory adjustments, movement audit metadata, idempotency, permission-aware frontend controls and interrupted-request recovery.

The milestone remains subject to pull request review, GitHub Actions verification and merge acceptance.

Centralized order management, inventory reservations, multiple inventory locations, channel allocations, safety stock buffers, live marketplace integrations and inventory synchronization remain outstanding.

**Production status:** Not production ready.

---

## 2. Current Development Foundation

### 2.1 Current Development Checkpoint: 20 December 2026

Development has progressed beyond the Business Membership Management Phase 2B milestone, authenticated frontend integration, foundational catalogue implementation and product and variant editing milestones.

The authenticated frontend and business workspace implementation was merged into `main` through PR #13 (`efc1289`).

Subsequent merged milestones include:

| Milestone                      | Reference                 |
| ------------------------------ | ------------------------- |
| Catalogue foundation           | Merged baseline `5c71fd9` |
| Catalogue documentation update | PR #18, `a2babad`         |
| Product Update API             | PR #19, `0e30e03`         |
| Product Variant Editing API    | PR #20, `1ab6dcd`         |

**Latest recorded merged main baseline:** `1ab6dcd`.

**Current implementation branch:** `feature/operational-inventory-adjustments`.

**Current milestone:** Operational Inventory Adjustments.

**Milestone status:** Implementation and local verification completed. Pull request, CI verification and merge acceptance pending.

**Documentation status:** Development documentation v1.9 remains the latest merged version. Development documentation v2.0 is planned to capture the operational inventory milestone and subsequent engineering progress.

### 2.2 Implemented Frontend Functionality

The merged frontend implementation includes:

- Typed authenticated API client.
- Authentication context and session management.
- Login page.
- Business workspace selection.
- Authenticated application navigation.
- Tenant-scoped dashboard.
- Inventory listing with name and SKU search.
- Inventory stock-status filtering.
- Inventory pagination.
- Improved inventory empty states.

The current operational inventory feature branch additionally includes:

- Permission-aware inventory adjustment actions.
- Stock increase and decrease workflows.
- Adjustment reason and optional notes.
- Quantity validation.
- Estimated resulting stock.
- Prevention of invalid negative stock adjustments.
- Adjustment submission feedback.
- Interrupted-request recovery.
- Persistent unresolved adjustment requests.
- Safe retry using the original idempotency key.
- Cross-tab submission coordination.
- Cross-tab recovery synchronization.
- Automatic inventory refresh following confirmed adjustments.
- Shared asynchronous resource handling.
- Improved dialog and navigation accessibility behavior.

The operational adjustment UI has been manually verified in the local development environment.

These capabilities do not establish production readiness.

### 2.3 Implemented Backend and Development Tooling

The current backend and development environment include:

- Business-scoped dashboard and inventory APIs.
- Authentication and account activation.
- Business membership management.
- Membership invitations and lifecycle operations.
- Business-scoped authorization.
- Guarded opening-balance import functionality.
- Guarded local development launcher.
- Separate development database configuration.
- Synthetic development authentication fixtures.
- Synthetic development inventory fixtures.
- Product and variant catalogue APIs.
- Product and variant editing APIs.
- Catalogue-to-inventory linking.
- Transactional manual inventory adjustments.
- Inventory adjustment audit metadata.
- Centralized database environment validation.
- Protected integration-test database factories.

The synthetic inventory dataset contains 45 records across two demonstration businesses, with overlapping SKU identifiers to support tenant-isolation testing.

These fixtures are development-only data and must never be treated as authoritative Fimonaa inventory.

### 2.3A Implemented Product and Variant Catalogue

The foundational catalogue feature was merged into `main` after GitHub CI passed.

The local main branch subsequently reached the catalogue checkpoint `5c71fd9`.

Implemented backend capabilities include:

- `products` with tenant-scoped identifiers, optional product codes, names, categories, descriptions and draft/active/archived statuses.
- `product_variants` with tenant-scoped SKU uniqueness, flexible JSONB attributes, optional barcode and draft/active/archived statuses.
- Industry-independent variant attributes that are not limited to clothing sizes and colours.
- Business-scoped catalogue search, filtering and pagination.
- Tenant-scoped catalogue-to-inventory relationships.
- Idempotent inventory linking.
- Product editing.
- Product variant editing.

Implemented catalogue endpoints include:

- `POST /api/catalog/products`
- `GET /api/catalog/products`
- `POST /api/catalog/products/:productId/variants`
- `PATCH /api/catalog/products/:productId`
- `PATCH /api/catalog/variants/:variantId`
- `POST /api/catalog/variants/:variantId/inventory-link`

Catalogue mutations are protected by existing authentication, business context and role-based authorization rules.

Owner, admin and inventory-manager roles may perform authorized catalogue mutations.

All five established business roles may access authorized catalogue listing functionality.

Database migrations introduced by the catalogue milestone:

1. `1793200000000-CreateProductCatalog.ts`
2. `1793300000000-CreateCatalogInventoryLinks.ts`
3. `1793400000000-EnforceCatalogInventorySkuConsistency.ts`
4. `1793500000000-RefineCatalogInventorySkuValidation.ts`

These migrations establish:

- Product and variant tables.
- Tenant-scoped uniqueness.
- Tenant-scoped foreign keys.
- One-to-one variant and inventory associations.
- SKU equality enforcement.
- Protection against inconsistent independent SKU changes.

Catalogue linking does not modify inventory quantities.

The original catalogue milestone recorded 451 passing integration tests across 24 suites and 12 applied migrations in the isolated integration-test database.

Product and variant editing were subsequently implemented and merged through PRs #19 and #20.

Outstanding catalogue capabilities include:

- Operational catalogue administration UI.
- Supplier master records.
- Supplier associations.
- Stock receipt attribution.
- Automatic workbook-based product grouping.
- Configurable SKU generation.
- Barcode generation and label printing.
- Advanced image management.
- External channel product and variant mappings.

### 2.3B Operational Inventory Adjustments

**Status:** Implemented and locally verified. Merge acceptance pending.

The operational inventory adjustment milestone introduces controlled stock mutations against existing tenant-scoped inventory records.

Implemented endpoint:

`POST /api/inventory/:inventoryId/adjustments`

Authorized roles:

- Owner.
- Admin.
- Inventory manager.

The endpoint supports:

- Positive stock adjustments.
- Negative stock adjustments.
- Required adjustment reason.
- Optional adjustment notes.
- Required UUID idempotency key.
- Inventory record identification using its internal UUID.

The backend implementation provides:

- Tenant-scoped inventory lookup.
- Transactional inventory updates.
- PostgreSQL row-level locking.
- Transaction-scoped advisory locking for idempotency.
- Prevention of negative resulting stock.
- PostgreSQL integer range validation.
- Atomic stock and movement persistence.
- Idempotent replay of previously successful requests.
- Conflict detection when an existing idempotency key is reused with different request details.
- Audit metadata recording the responsible user.
- Preservation of the original opening balance.

Successful adjustments return the recorded movement information, including:

- Inventory identifier.
- Movement identifier.
- SKU.
- Movement type.
- Previous quantity.
- Quantity change.
- Resulting quantity.
- Reason.
- Notes.
- Responsible user identifier.
- Idempotency key.
- Creation timestamp.

The current movement type is `MANUAL_ADJUSTMENT`.

The existing opening-balance movement functionality remains supported.

The new migration is:

`1793600000000-AddInventoryAdjustmentAuditFields.ts`

It introduces:

- `performed_by_user_id`
- `idempotency_key`
- `reason`
- Tenant-scoped idempotency uniqueness.
- Foreign key protection for the responsible user.
- Manual adjustment audit constraints.

Automatic rollback of this migration is intentionally prohibited pending a reviewed data-preserving rollback procedure.

The operational adjustment implementation does not introduce:

- Order reservations.
- Supplier-specific stock receipts.
- Location-specific inventory balances.
- Channel allocations.
- Safety stock calculations.
- Live external synchronization.
- A complete inventory movement history UI.

The current `available_stock` field remains the existing operational quantity.

It must not be interpreted as a complete implementation of separate physical, reserved and available inventory balances.

### 2.3C Frontend Adjustment Reliability and Recovery

The frontend adjustment workflow uses a dedicated submission and recovery mechanism to prevent accidental duplicate stock mutations.

The implementation includes:

- Client-side validation before submission.
- A generated idempotency key for each new adjustment.
- Persistent storage of unresolved requests before network submission.
- Explicit retry of the original request.
- Separation of confirmed rejection from uncertain outcomes.
- Preservation of unresolved requests after network interruption.
- Recovery after browser reload.
- Recovery after logout and subsequent authentication by the same user.
- User and business scoped recovery storage.
- Cross-tab coordination using browser Web Locks.
- Cross-tab synchronization using storage events.
- Inventory refresh after confirmed local or externally resolved adjustment workflows.

Authentication tokens are not stored in the adjustment recovery records.

A retry must preserve the original adjustment identity and request details.

The frontend must not generate a new adjustment request merely because the outcome of an earlier request is uncertain.

Known limitations:

- Recovery is currently scoped to the browser and its local storage.
- Cross-device recovery is not implemented.
- Clearing browser storage can remove locally persisted recovery information.
- Corrupted recovery records require controlled resolution.
- Browsers without the required locking or storage capabilities may be unable to submit adjustments safely.
- Simultaneous real-browser contention has not been exhaustively manually tested.
- A lost network response after a committed transaction has not been independently simulated in the browser.
- Backend idempotency and concurrency tests provide coverage for relevant replay and transaction scenarios.

A future server-side operational request history may improve recovery visibility across devices.

### 2.3D Centralized Database Safety

Database environment validation has been consolidated around a shared local PostgreSQL connection policy.

The implementation includes:

- Explicit database allowlisting by environment.
- Localhost-only development and integration-test connections.
- Rejection of unsupported database connection protocols.
- Rejection of connection URL query parameters and fragments.
- Rejection of inherited PostgreSQL environment overrides at validated connection boundaries.
- Separate guarded development and integration-test configuration.
- Protected ordinary integration-test DataSource creation.
- Protected migration-test DataSource creation.
- Disabled automatic schema synchronization.
- Disabled automatic migration execution during DataSource initialization.

Production database access remains intentionally disabled by the current environment validation policy.

The guarded development launcher sanitizes inherited database environment variables before starting approved local commands.

Integration-test configuration must explicitly identify the isolated test database.

Stale generated JavaScript and declaration artifacts were identified and removed from the API source and test directories.

Backend unit and integration regressions were subsequently repeated without the Jest cache.

The database URL policy is an application-level safety control.

It does not replace:

- Database-level permissions.
- Independent environment verification.
- Actual database identity checks.
- Credential isolation.
- Backup and recovery procedures.
- Production deployment authorization.

### 2.4 Latest Recorded Verification

The following results represent the latest local operational inventory milestone verification.

| Verification                         | Recorded result             |
| ------------------------------------ | --------------------------- |
| Backend unit tests                   | 523 passed across 41 suites |
| Backend integration tests            | 546 passed across 29 suites |
| Database safety script tests         | 18 passed                   |
| Frontend tests                       | 221 passed across 10 suites |
| Total automated tests                | 1,308 passed                |
| Backend ESLint                       | Passed                      |
| Frontend ESLint                      | Passed                      |
| Backend build                        | Passed                      |
| Frontend build                       | Passed                      |
| Local manual inventory verification  | Passed for tested scenarios |
| Local development migrations         | 13 applied                  |
| Isolated integration-test migrations | 13 applied                  |
| CI workflow YAML parsing             | Passed                      |
| Fresh CI PostgreSQL initialization   | Pending                     |
| Operational inventory feature merge  | Pending                     |

The backend unit and integration suites were rerun after the final database safety factory changes and stale artifact removal.

The frontend and database safety script results are from their respective latest successful local runs.

The total of 1,308 represents the sum of the latest distinct automated test categories.

Historical test counts must not be added to this total.

These results do not represent a newly executed GitHub Actions run.

### 2.4A Manual Operational Inventory Verification

Manual development verification covered:

- Authorized inventory increases.
- Authorized inventory decreases.
- Invalid negative stock prevention.
- Persistence after page refresh.
- Permission-aware adjustment controls.
- Viewer restrictions.
- Business workspace isolation.
- Offline adjustment submission.
- Recovery after network restoration.
- Recovery after browser reload.
- Recovery after reauthentication.
- Cross-tab recovery visibility.
- Retry from another browser tab.
- Automatic inventory refresh across tabs.

A final read-only database verification confirmed:

- Six manual adjustment movements within the tested demonstration SKU scope.
- Six distinct idempotency keys.
- Correct recorded quantity transitions.
- Correct restoration of the tested inventory balances.
- Preservation of the original initial stock quantities.

The tested demonstration SKU had an initial stock of 15 and a final available stock of 10 in each of the two demonstration businesses.

These are synthetic development records, not Fimonaa production inventory.

No duplicate manual movements were observed within the verified scope.

### 2.4B Continuous Integration

The existing GitHub Actions workflow has been extended on the current feature branch.

Workflow:

`.github/workflows/ci.yml`

Configured jobs:

| Job                      | Responsibility                                                |
| ------------------------ | ------------------------------------------------------------- |
| `api-checks`             | Backend build, lint, unit tests and database safety scripts   |
| `web-checks`             | Frontend build, lint and tests                                |
| `api-integration-checks` | Isolated PostgreSQL service, migrations and integration tests |

The jobs reuse existing application scripts.

The integration job is configured to:

1. Provision a temporary PostgreSQL 16 service.
2. Create the isolated integration-test database.
3. Generate disposable test configuration.
4. Generate a dedicated JWT secret.
5. Apply migrations through the existing guarded migration script.
6. Execute the backend integration suite.

The synthetic opening-balance workbook is tracked in Git:

`apps/api/test/fixtures/opening-balance-test.xlsx`

CI must not depend on Fimonaa's actual inventory workbook or local development credentials.

The workflow YAML has been parsed successfully and all three job identifiers have been verified.

PostgreSQL 16 is the provisional CI baseline.

The local PostgreSQL major version has not been independently confirmed.

Fresh database initialization and successful execution of the expanded workflow remain pending GitHub Actions verification.

### 2.5 Current Implementation Boundaries

The following functionality remains planned or incomplete:

- Frontend business membership administration.
- Business invitation management screens.
- Business onboarding and provisioning.
- Operational catalogue administration UI.
- Supplier master records.
- Supplier-specific stock receipts.
- Dedicated inventory movement history API and UI.
- Complete physical, reserved and available stock separation.
- Multiple inventory location management.
- Centralized order processing.
- Inventory reservations.
- Channel-specific inventory allocations.
- Safety stock buffers.
- Live Shopify order ingestion.
- Live marketplace integrations.
- Inventory synchronization.
- Production reconciliation and recovery workflows.
- Advanced product and variant image management.
- Repeatable, non-destructive workbook reconciliation.
- Controlled workbook discrepancy resolution.
- Configurable per-business SKU generation.
- Barcode generation and label printing.
- Production deployment infrastructure.
- Comprehensive production security assessment.

Manual inventory adjustments are implemented but must not be represented as a complete production inventory domain.

### 2.6 Next Recommended Engineering Milestone

**Workbook Reconciliation and Operational Catalogue Completion**

**Status:** Next engineering milestone following acceptance of the operational inventory adjustment feature.

The immediate next activity is a focused analysis of the latest authoritative Fimonaa workbook.

The analysis must inspect:

- Actual workbook sheets.
- Column headings.
- Product and variant records.
- SKU identifiers.
- Stock quantities.
- Barcode information.
- Supplier and vendor entries.
- Product grouping.
- Existing operational workflows.

The first implementation slice should provide deterministic, read-only reconciliation between the latest workbook and existing tenant-scoped inventory and catalogue records.

Historical imports must not be treated as current inventory.

The implementation must reuse existing inventory, catalogue, import and authorization components rather than duplicate completed functionality.

Supplier workflows, operational catalogue UI and stock movement visibility should subsequently be prioritized according to their importance for replacing the workbook.

---

## 2A. Catalogue-to-Inventory Design Decisions

- Internal product and variant identifiers are UUIDs.
- Externally meaningful SKUs are unique within each business, not globally.
- Existing inventory SKU records retain their own UUIDs and quantities.
- A link associates an existing inventory SKU with one variant in the same business without copying or decrementing stock.
- The relationship table enforces one-to-one associations and tenant-scoped foreign keys.
- SKU equality is checked by PostgreSQL triggers.
- The linking service obtains `FOR UPDATE` locks on the variant and matching inventory row before inspecting or inserting the relationship.
- PostgreSQL row-locking and trigger tests cover relevant concurrent scenarios.
- Existing barcodes may be preserved in the optional variant barcode field.
- Official GS1 identifier generation and barcode label printing are not implemented.
- Shopify product and variant identifiers belong in future channel mapping structures, not in the core variant identifier model.
- Fimonaa's SKU naming convention must not become a platform-wide constraint.
- Future businesses may use different SKU templates or manual identifiers.
- Supplier records must be modeled independently from product records.
- Industry-specific attributes must not require separate core inventory architectures.

---

## 3. Historical Backend Milestone

### 3.1 Business Membership Management Phase 2B

**Historical checkpoint:** 22 November 2026.

The backend Business Membership Management Phase 2B milestone was merged into `main` through PR #11 (`c852d35`).

The development baseline includes:

- Business-scoped inventory authorization through PR #6.
- Authentication and initial invitation lifecycle through PR #7.
- Read-only business membership management through PR #9.
- Expanded membership lifecycle and invitation workflows through PR #11.

### 3.2 Historical Verification

The recorded Phase 2B verification included:

| Verification            | Result |
| ----------------------- | -----: |
| Unit tests              |    348 |
| Unit test suites        |     31 |
| Integration tests       |    376 |
| Integration test suites |     19 |
| Total passing tests     |    724 |
| Total test suites       |     50 |

TypeScript compilation, ESLint, NestJS build and two GitHub checks passed during the implementation milestone.

These are historical results and are not included in the latest automated test total.

### 3.3 Implemented Membership Endpoints

- `GET /api/business-memberships`
- `GET /api/business-memberships/:membershipId`
- `PATCH /api/business-memberships/:membershipId/role`
- `POST /api/business-memberships/:membershipId/suspend`
- `POST /api/business-memberships/:membershipId/reactivate`
- `POST /api/business-memberships/:membershipId/remove`

### 3.4 Implemented Invitation Endpoints

- `POST /api/auth/business-membership-invitations`
- `POST /api/auth/business-membership-invitations/accept`
- `GET /api/auth/business-membership-invitations`
- `GET /api/auth/business-membership-invitations/:invitationId`
- `POST /api/auth/business-membership-invitations/:invitationId/revoke`

### 3.5 Historical Database and Inventory State

At this historical checkpoint, the documented migration sequence contained eight TypeORM migrations.

The two latest migrations at that checkpoint introduced membership lifecycle fields and a dedicated business membership invitation table.

Both explicitly prohibit automatic rollback.

The historical opening-balance record in the protected PostgreSQL database contained:

- 318 SKUs.
- 2,027 available units.

These figures are historical and must not be represented as verified current inventory totals.

The original dashboard implementation read PostgreSQL inventory metrics without completed tenant-isolation verification.

Subsequent frontend development introduced business-scoped dashboard APIs and workspace integration.

Manual tenant-isolation checks passed in the development environment.

A comprehensive authorization and security audit remains required before production deployment.

### 3.6 Historical Development Priorities

At the Phase 2B checkpoint, the next recommended work included:

- Business Membership Administration UI.
- Authentication hardening.
- Comprehensive audit logging.
- Invitation delivery.
- Endpoint authorization review.
- Production migration verification.

These remain relevant outstanding workstreams.

However, the approved immediate engineering priority is now safe replacement of the authoritative workbook and establishment of the Production Inventory and Order Management Foundation.

---

## 4. Safety and Delivery Boundaries

Database safety, tenant isolation and inventory accuracy are mandatory throughout development.

### 4.1 Protected Inventory Authority

The existing Fimonaa Excel SKU workbook remains the authoritative inventory source until an explicitly approved production cutover.

Commerce Hub must not independently replace this authority during development.

The existence of inventory records in PostgreSQL does not establish that Commerce Hub has become the production inventory source of truth.

The workbook is actively maintained and may change daily.

Every reconciliation or migration activity must use an explicitly identified current source snapshot.

Historical database quantities must not override newer workbook values.

### 4.2 Protected Database Restrictions

The protected database is:

`fimonaa_commerce`

Do not execute any of the following against this database without explicit authorization:

- Database migrations.
- Imports.
- Seeds.
- Destructive SQL.
- Integration tests.
- Inventory adjustments.
- Stock movement operations.
- Schema modifications.
- Other database-writing operations.

No protected-database operation is authorized by this implementation plan.

### 4.3 Local Database Environments

The project uses three distinct PostgreSQL database environments:

| Database                       | Purpose                                                    |
| ------------------------------ | ---------------------------------------------------------- |
| `fimonaa_commerce`             | Protected database containing historical inventory records |
| `fimonaa_commerce_dev`         | Approved local development database                        |
| `fimonaa_commerce_import_test` | Isolated integration-test database                         |

Local development must use the Git-ignored configuration file:

`apps/api/.env.development.local`

The guarded development launcher is:

`node apps/api/scripts/run-local-dev.cjs <command>`

Supported commands include:

- `api`
- `migration:show`
- `migration:run`
- `seed:dev-auth`
- `seed:dev-inventory`

The launcher validates database configuration and prevents accidental execution against unauthorized databases.

Migrations and seeds remain database-writing operations and must be reviewed before execution.

The standard `apps/api/.env` file was previously found to reference the protected database.

Its local configuration was subsequently corrected to target the approved development database.

The standard environment file must not be assumed safe without verification.

The guarded development launcher remains the approved local execution mechanism.

Database credentials and JWT secrets must remain outside Git.

### 4.4 Integration Test Restrictions

Automated integration tests must target only:

`fimonaa_commerce_import_test`

The required test environment file is:

`apps/api/.env.test`

Required database safety assertions must remain enabled.

Integration tests must not be executed until the target database configuration has been independently verified.

Integration tests must use synthetic fixtures rather than actual Fimonaa inventory.

Automatic schema synchronization must remain disabled.

Migration application must use the approved guarded test migration mechanism.

### 4.5 Migration Restrictions

The current source-controlled feature branch contains 13 TypeORM migrations.

All 13 have been reported applied in the approved local development database and isolated integration-test database.

The migration sequence is:

1. `1761070000000-CreateBusinessWorkspace.ts`
2. `1761080000000-CreateFoundationalInventoryTables.ts`
3. `1792600000000-AddBusinessOwnershipToInventory.ts`
4. `1792700000000-AddBusinessOwnershipToOpeningBalanceImports.ts`
5. `1792800000000-AddTenantScopedSkuIdentifiers.ts`
6. `1792900000000-CreateUserInvitations.ts`
7. `1793000000000-AddBusinessMembershipLifecycle.ts`
8. `1793100000000-CreateBusinessMembershipInvitations.ts`
9. `1793200000000-CreateProductCatalog.ts`
10. `1793300000000-CreateCatalogInventoryLinks.ts`
11. `1793400000000-EnforceCatalogInventorySkuConsistency.ts`
12. `1793500000000-RefineCatalogInventorySkuValidation.ts`
13. `1793600000000-AddInventoryAdjustmentAuditFields.ts`

Their presence in Git, development or integration-test databases does not establish that they have been applied to the protected database.

Any future migration must undergo:

1. Schema review.
2. Tenant-isolation review.
3. Data preservation review.
4. Development database verification.
5. Isolated integration testing.
6. Backup and recovery planning.
7. Explicit production authorization.

### 4.6 External Integration Restrictions

Do not enable:

- Live Shopify inventory writes.
- Marketplace stock writes.
- Production inventory synchronization.
- Unauthorized order processing.
- Automatic source-of-truth cutover.

External integrations must remain disabled until their authorization, security, reconciliation and operational requirements have been satisfied.

### 4.7 Dependency Security and Production Deployment

Dependency security remediation was performed during the operational inventory milestone.

The recorded dependency audit initially reported:

- 30 moderate findings.
- Two critical findings.

Targeted compatible dependency updates removed the reported critical findings.

The subsequent recorded audit reported 26 moderate findings.

The production dependency audit reported three moderate findings associated with the TypeORM dependency chain involving `glob` and `minimatch`.

The automated remediation recommendation involved a potentially breaking TypeORM major-version upgrade.

A forced dependency upgrade was intentionally avoided.

Outstanding requirements include:

- Review the current dependency audit before deployment.
- Assess practical exploitability of remaining production findings.
- Evaluate compatible remediation options.
- Verify TypeORM and NestJS compatibility before any major upgrade.
- Resolve findings or obtain explicit documented risk acceptance.
- Establish production-specific database access controls.
- Verify deployment packaging of shared database validation utilities.
- Complete production security and operational readiness reviews.

Production deployment remains blocked pending these requirements and explicit authorization.

---

## 5. Implementation Strategy

The implementation will follow a phased approach.

The immediate objective is to establish a reliable operational inventory foundation that can safely replace the existing workbook, followed by centralized order management and controlled external synchronization.

### 5.1 Recommended Delivery Sequence

| Phase | Workstream                                 | Current status                                                |
| ----- | ------------------------------------------ | ------------------------------------------------------------- |
| 0     | Existing-codebase gap analysis             | Partially completed                                           |
| 1     | Inventory domain and transaction ledger    | Manual adjustment slice implemented; broader phase incomplete |
| 2     | Multiple inventory locations               | Planned                                                       |
| 3     | Order management and reservations          | Planned                                                       |
| 4     | Fixed channel allocations and safety stock | Planned                                                       |
| 5     | Background processing and reconciliation   | Planned                                                       |
| 6     | Excel migration preparation and validation | Next prioritized implementation slice                         |
| 7     | Shopify integration                        | Planned                                                       |
| 8     | Controlled production cutover              | Planned; not authorized                                       |
| 9     | Myntra integration                         | Subject to feasibility                                        |
| 10    | Additional operational functionality       | Partially addressed by enabling milestones                    |
| 11    | Fimonaa Finland onboarding                 | Future                                                        |
| 12    | Commercial SaaS expansion                  | Future                                                        |

The phase numbering preserves the original architecture roadmap.

It does not require strictly sequential implementation of every workstream.

The catalogue foundation, product and variant editing and operational manual inventory adjustments have been delivered as enabling implementation slices.

To reduce time to safe workbook replacement, prioritize:

1. Read-only workbook analysis.
2. Deterministic SKU mapping.
3. Dry-run reconciliation.
4. Operational catalogue workflows.
5. Supplier and stock receipt workflows required by actual business operations.
6. Inventory movement visibility.
7. Production readiness and controlled cutover preparation.

Order management, channel synchronization and advanced SaaS functionality should be introduced incrementally according to operational dependencies.

Any proposal to reduce or change existing cutover prerequisites must be explicitly reviewed and approved.

No phase is considered complete merely because its architecture has been documented.

### 5.2 Implementation Principles

Each phase must:

1. Reuse existing functionality where appropriate.
2. Preserve tenant isolation.
3. Avoid unauthorized protected-database changes.
4. Introduce migrations incrementally.
5. Include automated tests.
6. Include authorization checks.
7. Define operational failure handling.
8. Provide clear acceptance criteria.
9. Preserve backward compatibility where required.
10. Receive review before proceeding to dependent phases.
11. Avoid unnecessary duplication and premature abstractions.
12. Include meaningful explanatory code comments.
13. Preserve industry-independent core domain concepts.
14. Prioritize operational value over optional feature expansion.

---

## 6. Phase 0: Existing-Codebase Gap Analysis

**Status:** Partially completed for catalogue and operational inventory adjustments. Focused workbook reconciliation analysis remains next.

**Objective:** Establish an accurate understanding of the current implementation before introducing additional production inventory and order management functionality.

### 6.1 Repository and Architecture Review

Inspect:

- `apps/api`
- `apps/web`
- `apps/worker`
- `libs/domain`
- `libs/infrastructure`
- Existing TypeORM entities.
- Existing database migrations.
- Existing inventory services.
- Existing authentication and authorization services.
- Existing tests.
- Existing API contracts.
- Existing frontend inventory components.

Do not assume functionality exists solely because a module, entity or directory is present.

### 6.2 Product and Catalogue Review

Determine:

- How products are represented.
- How variants are represented.
- How SKUs are identified.
- How SKU uniqueness is enforced per tenant.
- How sizes and colours are stored.
- Whether barcode fields exist.
- How product and variant status is represented.
- Whether catalogue records can support multiple sales channels.
- Whether external channel identifiers are already modeled.
- Which workbook workflows require additional catalogue functionality.
- Which supplier relationships must be introduced.

The foundational catalogue, product and variant editing and inventory linking capabilities have already been implemented.

Further analysis must build on these components.

### 6.3 Inventory Review

Determine:

- Existing inventory tables and relationships.
- Current stock quantity calculations.
- Whether physical and available stock are distinguished.
- Whether reserved stock is represented.
- Whether stock movements are recorded.
- Whether adjustments are auditable.
- Whether multiple inventory locations are supported.
- Whether concurrent inventory updates are protected.
- Whether existing inventory data can be migrated safely.
- Which movement history and receipt workflows are required.

Transactional manual inventory adjustments and their audit metadata have already been implemented.

The broader inventory domain remains incomplete.

### 6.4 Order and Integration Review

Determine:

- Whether internal order entities exist.
- Whether order items map to internal variants.
- Whether order status transitions are modeled.
- Whether reservation logic exists.
- Whether idempotency controls exist.
- Whether background processing infrastructure exists.
- Whether webhook handling is implemented.
- Whether synchronization status and retries are supported.

### 6.5 Security Review

Verify:

- Tenant-scoped queries.
- Business membership authorization.
- Inventory mutation permissions.
- Cross-business access prevention.
- API input validation.
- Audit logging requirements.
- Database environment isolation.
- Credential handling.
- Production dependency security.
- Recovery behavior.

### 6.6 Deliverables

The gap analysis must produce:

1. Existing functionality inventory.
2. Missing functionality assessment.
3. Entity and database relationship review.
4. Proposed inventory domain model.
5. Proposed order domain model.
6. Proposed channel allocation model.
7. Migration requirements.
8. Implementation dependencies.
9. Security and operational risks.
10. Recommended first implementation task.

### 6.7 Acceptance Criteria

Phase 0 is complete when:

- Existing functionality has been verified against source code.
- Missing capabilities are documented.
- Proposed changes have been reviewed for compatibility.
- Database safety requirements are confirmed.
- The implementation sequence has been approved.

---

## 7. Phase 1: Production Inventory Domain and Ledger

**Status:** Partially implemented.

Transactional manual inventory adjustments have been implemented and locally verified.

The complete production inventory domain remains outstanding.

### 7.1 Objective

Establish an auditable inventory model capable of supporting accurate stock operations across multiple sales channels.

### 7.2 Inventory Quantities

The inventory model must distinguish:

- Physical stock.
- Reserved stock.
- Available stock.
- Safety stock buffer.
- Channel-allocated stock.
- Unallocated stock.

These quantities must have precise definitions.

Physical stock represents units physically held at an inventory location.

Reserved stock represents units committed to orders or other approved reservations.

Available stock represents units eligible for further commitment after accounting for applicable reservations and inventory rules.

Safety stock buffers reduce quantities offered for sale through designated channels.

Channel allocations determine how eligible inventory is distributed across connected sales channels.

**Important:** Channel allocations and safety stock buffers must not be treated as additional physical inventory or deducted twice.

The current inventory implementation maintains an existing available stock quantity.

The separate physical, reserved and allocated stock model must be introduced through reviewed incremental changes.

### 7.3 Inventory Ledger

Implement an auditable stock movement ledger.

| Movement type                           | Current status |
| --------------------------------------- | -------------- |
| Opening balance                         | Implemented    |
| Manual adjustment                       | Implemented    |
| Stock receipt                           | Planned        |
| Order reservation                       | Planned        |
| Reservation release                     | Planned        |
| Order fulfillment                       | Planned        |
| Return receipt                          | Planned        |
| Damaged stock adjustment                | Planned        |
| Dedicated inventory correction workflow | Planned        |
| Location transfer                       | Planned        |

Each movement must record appropriate:

- Business identifier.
- Product variant or SKU identifier.
- Inventory location, when location support is introduced.
- Movement type.
- Quantity.
- Reference entity.
- Actor or system source.
- Timestamp.
- Audit metadata.

Manual adjustment movements currently include quantity changes, resulting stock, reason, optional notes, responsible user and idempotency key.

The existing movement ledger must be extended rather than replaced with a duplicate stock history mechanism.

### 7.4 Transaction Safety

Inventory operations must support:

- Atomic database transactions.
- Concurrency protection.
- Prevention of negative eligible stock.
- Idempotent processing.
- Validation of authorized mutations.
- Recovery from partial failures.

These controls are implemented for the current manual adjustment workflow.

Equivalent controls must be applied to future stock receipt, reservation, fulfillment, return and transfer workflows.

### 7.4A Operational Inventory Interface

The current frontend supports authorized manual adjustments directly from the inventory listing.

Future operational inventory improvements should include:

- Inventory record details.
- Movement history.
- Movement filtering.
- Responsible user visibility.
- Stock receipt workflows.
- Supplier attribution.
- Reconciliation discrepancy visibility.
- Appropriate operational exports.
- Location-specific quantities when supported.

The existing adjustment UI and shared submission mechanisms should be reused where appropriate.

### 7.5 Acceptance Criteria

The complete phase is accepted when:

1. Inventory quantities have documented definitions.
2. Stock movements are auditable.
3. Concurrent operations cannot allocate the same eligible unit twice.
4. Duplicate operations do not cause duplicate deductions.
5. Tenant isolation is verified.
6. Automated tests cover stock invariants and failure scenarios.
7. Required operational stock receipt workflows are available.
8. Authorized users can review movement history.
9. Operational recovery procedures are documented.

The manual adjustment implementation satisfies a subset of these criteria.

It does not establish completion of the entire phase.

---

## 8. Phase 2: Multiple Inventory Locations

**Status:** Planned.

### 8.1 Objective

Support inventory management across multiple physical locations.

Fimonaa India will initially use one default inventory location.

However, the core data model must support future multiple-location operation without unnecessary redesign.

### 8.2 Location Model

Each location should support:

- Business ownership.
- Unique location identifier.
- Location name.
- Active or inactive status.
- Inventory quantities by SKU or variant.
- Authorized operational access.
- External channel location mappings where applicable.

### 8.3 Location-Specific Inventory

The system must track physical, reserved and available stock separately for each location.

Inventory from different locations must not be combined into a sellable quantity unless an approved allocation or fulfillment rule permits it.

### 8.4 Future Transfers

Location transfers are a later operational capability.

Their data model must account for:

- Source location.
- Destination location.
- Quantity.
- Transfer status.
- Dispatch and receipt events.
- Audit history.

### 8.5 Acceptance Criteria

The phase is complete when:

- Inventory records are location-aware.
- A default location can support Fimonaa India.
- Tenant isolation is preserved.
- Location-specific stock calculations are tested.
- Future multi-location expansion does not require redesigning the inventory authority model.

---

## 9. Phase 3: Centralized Order Management

**Status:** Planned.

### 9.1 Objective

Establish a centralized order management foundation that can process orders originating from different sales channels.

### 9.2 Order Sources

The architecture must support orders originating from:

- Commerce Hub.
- Shopify.
- Myntra, where integration is available.
- Physical retail stores.
- Future connected marketplaces.
- Other approved business channels.

### 9.3 Order Data Model

An order should record:

- Business identifier.
- Internal order identifier.
- External channel identifier.
- External order reference.
- Order source.
- Order status.
- Order items.
- Internal SKU or variant mappings.
- Quantities.
- Applicable inventory location.
- Reservation references.
- Fulfillment information.
- Cancellation and return information.
- Relevant timestamps.
- Processing and synchronization status.

### 9.4 Order Lifecycle

The architecture must support appropriate states for:

- Order received.
- Validation.
- Inventory reservation.
- Processing.
- Packed.
- Dispatched.
- Fulfilled.
- Cancelled.
- Returned.
- Exception handling.

The exact lifecycle must be finalized during implementation design.

Marketplace-specific states must be mapped carefully without losing their original meaning.

### 9.5 Inventory Reservations

When an order is accepted for processing, Commerce Hub must reserve eligible stock according to the relevant channel allocation and inventory rules.

Reservations must:

- Be transactional.
- Prevent duplicate deductions.
- Respect channel allocations.
- Respect safety stock buffers.
- Prevent overselling.
- Support controlled release on cancellation.
- Support reconciliation after failures.

### 9.6 Returns and Cancellations

Cancellation must release or reverse inventory commitments according to the order's actual fulfillment state.

Returned inventory must not automatically become sellable.

The system must support inspection and disposition rules, including:

- Sellable return.
- Damaged return.
- Quarantined inventory.
- Rejected return.

### 9.7 Invoice Architecture

Shopify will remain responsible for invoice generation in existing Shopify workflows during the initial implementation.

Commerce Hub must not assume Shopify can issue invoices for orders originating from other channels.

The internal order architecture should remain extensible for future native invoicing, tax calculations, credit notes and country-specific compliance.

### 9.8 Acceptance Criteria

The phase is complete when:

1. Orders can be represented independently of their originating channel.
2. Order items map reliably to internal variants.
3. Reservations are transactional.
4. Duplicate order events do not duplicate stock movements.
5. Cancellations and returns follow controlled inventory rules.
6. Tenant isolation is verified.
7. Order lifecycle tests cover normal and exceptional scenarios.

---

## 10. Phase 4: Channel Allocations and Safety Stock

**Status:** Planned.

### 10.1 Objective

Allow businesses to distribute available inventory across sales channels while minimizing overselling risk.

### 10.2 Fixed Channel Allocations

Fixed channel allocations are the approved initial strategy.

For example:

| Inventory measure      | Quantity |
| ---------------------- | -------: |
| Physical stock         |        5 |
| Reserved stock         |        1 |
| Available stock        |        4 |
| Safety buffer          |        1 |
| Eligible channel stock |        3 |
| Myntra allocation      |        2 |
| Shopify allocation     |        1 |

The example illustrates the intended separation of inventory concepts.

The final calculation rules must be explicitly defined and tested during implementation.

### 10.3 Allocation Controls

Authorized users must be able to:

- View eligible inventory.
- View allocations by channel.
- Adjust channel allocations.
- View unallocated inventory.
- View pending synchronization.
- View confirmed external quantities.
- Identify discrepancies.

Allocation changes must not exceed eligible available inventory.

### 10.4 Safety Stock Buffers

The architecture should support configurable safety stock buffers.

Potential configuration levels include:

- Business.
- SKU or variant.
- Sales channel.

Configuration precedence must be explicitly defined.

Buffers must not create inconsistent inventory calculations or double deductions.

### 10.5 Synchronization-Aware Reallocation

Inventory must not be offered to another channel while a conflicting external update remains unresolved.

For example, reducing an allocation on Shopify does not immediately make those units safely available to Myntra if Shopify has not confirmed the reduction.

The system must track pending changes and prevent unsafe redistribution.

### 10.6 Future Allocation Strategies

Future capabilities may include:

- Shared inventory pools.
- Dynamic allocations.
- Demand-based allocation recommendations.
- Channel priority rules.
- Automated rebalancing.

These are outside the initial production scope.

### 10.7 Acceptance Criteria

The phase is complete when:

1. Allocations respect eligible stock.
2. Safety buffers are consistently applied.
3. Pending external updates prevent unsafe reallocations.
4. Authorized users can review allocation status.
5. Allocation changes are auditable.
6. Concurrent changes are protected.
7. Automated tests cover overselling and synchronization-delay scenarios.

---

## 11. Phase 5: Background Processing and Synchronization Reliability

**Status:** Planned.

### 11.1 Objective

Provide reliable infrastructure for processing external events and synchronizing inventory across connected channels.

### 11.2 Event Processing

The architecture should support:

- Verified webhook ingestion.
- Idempotent event handling.
- Background jobs.
- Transactional event persistence.
- Retry processing.
- Failure classification.
- Dead-letter or exception handling.
- Operational monitoring.

### 11.3 Reliability Requirements

The implementation must account for:

- Duplicate webhooks.
- Delayed events.
- Out-of-order events.
- Temporary channel outages.
- Network failures.
- Rate limits.
- Concurrent orders.
- Partial synchronization failures.
- Conflicting inventory updates.

### 11.4 Transactional Outbox

Where required, a transactional outbox or equivalent reliable delivery mechanism should ensure that inventory changes and synchronization events cannot silently diverge.

### 11.5 Synchronization Status

The system must distinguish:

- Internal authoritative quantity.
- Desired external quantity.
- Last confirmed external quantity.
- Pending synchronization.
- Failed synchronization.
- Reconciliation discrepancy.

### 11.6 Operational Visibility

Authorized users should be able to identify:

- Failed synchronization operations.
- Pending updates.
- Repeated retry failures.
- Inventory discrepancies.
- Channels requiring attention.

### 11.7 Acceptance Criteria

The phase is complete when:

1. Duplicate events are safely handled.
2. Failed operations can be retried.
3. Inventory changes remain auditable.
4. Synchronization failures are visible.
5. Recovery procedures are documented.
6. Reconciliation tests cover delayed and conflicting updates.

---

## 12. Phase 6: Excel SKU Workbook Migration

**Status:** Planned. Next prioritized implementation workstream.

### 12.1 Objective

Prepare a safe migration from the existing Fimonaa Excel SKU workbook to Commerce Hub.

The workbook remains authoritative until production cutover.

The migration must support actual Fimonaa business operations rather than merely reproduce spreadsheet rows in a database.

### 12.2 Source Analysis

The migration process must inspect the actual workbook structure.

Relevant fields may include:

- SKU.
- Product name.
- Variant.
- Size.
- Colour.
- Barcode.
- Stock quantity.
- Product status.
- Supplier or vendor.
- Other catalogue attributes.

The exact field mapping must be based on verified workbook data.

Missing or ambiguous information must not be invented.

Supplier and vendor names, including Kiyaan and Gudiya Impex, must not be interpreted as product records.

Supplier associations must be established only where the source supports them.

### 12.2A Immediate Reconciliation Implementation Slice

Start with a **read-only comparison** of the latest authoritative workbook against existing tenant-scoped inventory and catalogue records.

Record:

- Workbook file identity.
- Capture timestamp.
- Relevant worksheet identity.
- Mapping version.
- Target business.
- Reconciliation execution context.

Treat the workbook as mutable and do not silently reuse an older snapshot.

The first report should classify:

- Exact SKU matches.
- Workbook-only SKUs.
- Database-only SKUs.
- Quantity differences.
- Invalid or ambiguous rows.
- Duplicate SKUs.
- Catalogue grouping ambiguities.
- Barcode discrepancies where applicable.
- Supplier and vendor values that must not be interpreted as product records.

Preserve existing SKU strings.

Do not invent missing product attributes, sizes, barcodes or supplier associations.

Build deterministic dry-run output with no stock writes.

Require a reviewed mapping and separate explicit authorization before any controlled import or inventory mutation.

Historical database quantities must not override newer workbook values before cutover.

### 12.2B Reuse of Existing Implementation

The reconciliation implementation must review and reuse existing:

- Workbook parsing functionality.
- Opening-balance import validation.
- Tenant-scoped inventory queries.
- Product and variant catalogue.
- Catalogue-to-inventory linking.
- Inventory movement mechanisms.
- Database safety validation.
- Authorization infrastructure.

The existing opening-balance importer is not automatically suitable for repeated reconciliation or ongoing inventory synchronization.

Any required extension must preserve its existing import safety guarantees.

A separate reconciliation workflow may be necessary where its responsibilities differ from initial opening-balance import.

### 12.3 Data Validation

The migration process must identify:

- Duplicate SKUs.
- Missing identifiers.
- Invalid quantities.
- Inconsistent sizes or colours.
- Missing product relationships.
- Conflicting barcode information.
- Unsupported values.
- Ambiguous supplier associations.
- Records requiring manual review.

### 12.4 Import Strategy

The migration should support:

1. Read-only workbook analysis.
2. Mapping validation.
3. Dry-run import.
4. Error reporting.
5. Controlled development database testing.
6. Inventory reconciliation.
7. Explicit approval before production execution.

### 12.5 Reconciliation

Imported inventory must be reconciled against the approved source workbook.

Reconciliation must include:

- SKU counts.
- Variant counts.
- Stock quantities.
- Duplicate detection.
- Missing records.
- Unexpected records.
- Location assignments where applicable.
- Unresolved discrepancies.

Reconciliation results must distinguish verified source data from inferred or manually supplied mappings.

### 12.6 Production Cutover Preparation

The cutover plan must define:

- Approved source snapshot.
- Operational freeze or controlled transition window.
- Final reconciliation.
- Backup and recovery procedures.
- Integration enablement sequence.
- Responsible approvers.
- Monitoring.
- Rollback or recovery procedures.
- Post-cutover validation.

### 12.7 Acceptance Criteria

Migration preparation is complete when:

1. Workbook structure is verified.
2. Data mapping is documented.
3. Validation rules are tested.
4. Dry-run results are reviewed.
5. Reconciliation discrepancies are resolved.
6. Production cutover procedures are approved.

**Completion of migration preparation does not authorize production cutover.**

---

## 13. Phase 7: Shopify Integration

**Status:** Planned.

### 13.1 Objective

Establish Shopify as the first external sales channel integration.

### 13.2 Initial Integration Capabilities

The proposed integration includes:

- Authorized Shopify application setup.
- Secure authentication.
- Product and variant mapping.
- Shopify location mapping.
- Order ingestion.
- Verified webhook processing.
- Idempotent event handling.
- Inventory synchronization.
- Retry handling.
- Reconciliation.
- Operational monitoring.

### 13.3 Read-Only Integration Stage

The initial integration stage should prioritize read-only verification.

This may include:

- Product retrieval.
- Variant retrieval.
- External identifier mapping.
- Existing barcode retrieval.
- Order retrieval where authorized.
- Inventory comparison.
- Integration permission verification.

Existing Shopify product and variant records must be mapped to internal records without creating unnecessary duplicates.

Existing SKU and barcode identifiers should be preserved where verified.

No live inventory writes are authorized during this stage.

### 13.4 Inventory Synchronization

After the required architecture, testing and operational controls have been approved, Shopify inventory synchronization may be enabled through a separately authorized rollout.

Synchronization must respect:

- Internal authoritative inventory.
- Channel allocations.
- Safety stock buffers.
- Shopify location mappings.
- Pending external updates.
- Retry and reconciliation rules.

### 13.5 Security Requirements

Shopify OAuth, webhook verification and live integration credentials must be configured and tested before use.

Required scopes must be reviewed against the actual integration design.

Proposed scopes in existing scaffolding are not automatically approved.

Client secrets and access tokens must remain outside frontend code and Git.

### 13.6 Acceptance Criteria

The integration is ready for controlled rollout only when:

1. Required permissions are verified.
2. Product and variant mappings are accurate.
3. Order ingestion is idempotent.
4. Inventory synchronization respects allocations.
5. Failure recovery is tested.
6. Reconciliation is operational.
7. Monitoring is available.
8. Explicit rollout approval has been granted.

---

## 14. Phase 8: Controlled Production Cutover

**Status:** Planned. Not authorized.

### 14.1 Objective

Transfer inventory authority from the Excel SKU workbook to Commerce Hub through a controlled, validated and approved process.

### 14.2 Cutover Preconditions

The currently approved cutover prerequisites include:

- Inventory transactions are reliable.
- Order reservations are verified.
- Channel allocations are tested.
- Safety stock calculations are validated.
- Relevant integrations are operationally ready.
- Migration reconciliation is complete.
- Backup and recovery procedures are verified.
- Authorization and tenant-isolation reviews are complete.
- Monitoring is operational.
- Dependency security requirements are satisfied.
- Production database access controls are implemented.
- Explicit approval has been obtained.

A staged workbook replacement may be evaluated to reduce time to operational adoption.

Such a proposal must explicitly define:

- Which business workflows are included.
- Which capabilities remain manual.
- How orders and returns affect inventory.
- How inventory discrepancies are prevented.
- Which integrations remain disabled.
- How operational continuity is maintained.
- Which existing cutover prerequisites require revision.

A staged cutover is not automatically authorized by this implementation plan.

### 14.3 Cutover Execution

The approved execution plan must define:

1. Final authoritative inventory snapshot.
2. Operational transition window.
3. Final data import.
4. Inventory reconciliation.
5. Channel allocation initialization where applicable.
6. Controlled synchronization enablement where applicable.
7. Monitoring and discrepancy handling.
8. Post-cutover acceptance.

### 14.4 Recovery Planning

A recovery plan must address:

- Failed imports.
- Incorrect stock quantities.
- Integration outages.
- Duplicate orders.
- Synchronization discrepancies.
- Unexpected stock movements.
- Partial cutover failure.

### 14.5 Acceptance Criteria

The cutover is complete only when:

1. Inventory authority has been explicitly transferred.
2. Reconciliation has been accepted.
3. Approved integrations and operational workflows operate correctly.
4. Monitoring confirms expected behavior.
5. Operational ownership is established.
6. Final acceptance is recorded.

Until that point, the Excel SKU workbook remains authoritative.

---

## 15. Phase 9: Myntra and Additional Marketplace Integrations

**Status:** Planned, subject to feasibility.

### 15.1 Myntra Integration

Myntra is the next planned marketplace integration after Shopify.

Implementation depends on:

- Available seller APIs.
- Partner permissions.
- Authorized credentials.
- Supported order retrieval methods.
- Supported inventory update methods.
- Marketplace fulfillment rules.
- Integration testing.

The implementation must not assume that Myntra provides every required API capability.

Where direct APIs are unavailable, alternative workflows must be evaluated separately.

### 15.2 Other Marketplaces

Potential future integrations include:

- AJIO.
- AJIOGRAM.
- Nykaa Fashion.
- Other authorized retail channels.

Each connector must use only capabilities permitted for the relevant seller account.

### 15.3 Reusable Connector Architecture

Marketplace integrations should share common internal contracts for:

- Authentication.
- Product mapping.
- Order ingestion.
- Inventory synchronization.
- Retry handling.
- Reconciliation.
- Monitoring.
- Error reporting.

Channel-specific rules must remain isolated within their respective adapters.

### 15.4 Acceptance Criteria

A marketplace connector is considered operational only after:

1. Technical feasibility is verified.
2. Required permissions are obtained.
3. Order mapping is validated.
4. Inventory synchronization rules are tested.
5. Failure handling is verified.
6. Operational approval is granted.

---

## 16. Phase 10: Additional Operational Functionality

**Status:** Planned, with selected enabling capabilities already implemented.

The following capabilities remain important development priorities.

### 16.1 Business Membership Administration

Implement frontend workflows for:

- Membership listing.
- Membership details.
- Role management.
- Suspension.
- Reactivation.
- Removal.
- Invitation creation.
- Invitation management.

All actions must preserve existing backend authorization rules.

Existing membership and invitation APIs must be reused.

### 16.2 Business Onboarding

Implement:

- Business creation and provisioning.
- Initial owner assignment.
- Workspace setup.
- Business settings.
- Default inventory location creation.
- Authorized user management.

### 16.3 Security Hardening

Complete:

- Authentication review.
- Session management review.
- Endpoint authorization audit.
- Tenant-isolation verification.
- Input validation review.
- Credential management review.
- Audit logging.
- Dependency security assessment.
- Production database permission design.

Centralized local database safety validation is already implemented.

It does not replace a comprehensive production security review.

### 16.4 Operational Readiness

Implement and verify:

- Monitoring.
- Structured error reporting.
- Backup procedures.
- Restore testing.
- Deployment procedures.
- Incident response.
- Operational documentation.

### 16.5 Product and Variant Image Management

Advanced image management remains deferred.

The future implementation should support:

- Business-scoped product and variant image associations.
- Multiple images per product and variant.
- Primary image selection.
- Display ordering.
- Secure manual uploads.
- Private object storage.
- Image metadata.
- Authorization and tenant isolation.
- Frontend previews.
- Future authorized Shopify image retrieval.

The proposed architecture is preserved in Section 21 of `docs/development-documentation_v1.8.md`.

Image management must not delay the immediate production inventory and order management foundation.

### 16.6 Operational Catalogue Administration

The foundational catalogue backend and product and variant editing APIs are implemented.

Future frontend workflows should support:

- Product listing.
- Product creation.
- Product editing.
- Variant creation.
- Variant editing.
- Product and variant status management.
- Inventory relationship management.
- Search and filtering.
- Appropriate validation and permission-aware actions.

The implementation must reuse existing catalogue endpoints.

A new parallel catalogue model must not be introduced.

### 16.7 Supplier and Stock Receipt Management

Supplier functionality should support actual purchasing and inventory receipt workflows.

Potential capabilities include:

- Business-scoped supplier records.
- Supplier contact information.
- Supplier status.
- Product or variant supplier associations.
- Purchase references.
- Stock receipt records.
- Receipt quantities.
- Responsible user.
- Receipt timestamps.
- Inventory movement references.

The exact data model must be determined through workbook and operational workflow analysis.

A supplier may provide multiple products.

A product or variant may potentially be sourced from multiple suppliers.

Supplier relationships must not be inferred without supporting source information.

Stock receipts must reuse the inventory transaction and movement architecture.

Supplier-specific inventory must not become a duplicate inventory authority.

### 16.8 Configurable SKU Generation

The current system supports tenant-scoped SKU identifiers.

Existing SKU strings must be preserved during migration.

Future SKU functionality should support:

- Manual SKU entry.
- Business-specific SKU generation rules.
- Configurable prefixes.
- Configurable category or product identifiers.
- Configurable variant components.
- Sequence generation where required.
- Collision prevention.
- Preview before generation.

Fimonaa's existing SKU convention may be supported as a business-specific configuration.

It must not be enforced as a universal platform convention.

SKU generation must preserve tenant-scoped uniqueness and existing inventory relationship constraints.

### 16.9 Barcode Management and Label Generation

The existing catalogue supports an optional barcode field.

Future barcode workflows should support:

- Preservation of verified existing barcodes.
- Barcode association with internal variants.
- Barcode lookup.
- Barcode validation.
- Internal barcode generation where appropriate.
- Configurable label layouts.
- Batch label generation.
- Printable label output.

Internal barcode identifiers must be distinguished from official retail identifiers such as GTIN, EAN and UPC.

Official identifiers must be allocated and used according to applicable GS1 requirements.

Commerce Hub must not invent official retail identifiers or assume every marketplace accepts internal barcodes.

Existing Shopify and marketplace barcode mappings must be reconciled before replacement or synchronization.

---

## 17. Phase 11: Fimonaa Finland Onboarding

**Status:** Future.

Fimonaa Finland is the planned second production business implementation.

The architecture must support independent business workspaces with strict tenant isolation.

### 17.1 Operational Requirements

Future onboarding must evaluate:

- Business-specific inventory.
- Inventory locations.
- Product and variant catalogues.
- Sales channels.
- Currency.
- Tax requirements.
- Invoicing requirements.
- User permissions.
- Country-specific operational rules.

### 17.2 Tenant Isolation

Fimonaa India and Fimonaa Finland must not share inventory records, orders or business-sensitive data unless an explicitly designed and authorized cross-business workflow permits it.

### 17.3 Acceptance Criteria

Finland onboarding must demonstrate:

1. Independent inventory authority.
2. Independent business membership.
3. Independent orders.
4. Correct country-specific configuration.
5. Verified tenant isolation.
6. Operational readiness.

---

## 18. Phase 12: Commercial SaaS Expansion

**Status:** Future.

The long-term objective is to offer Commerce Hub to other small and growing retail businesses.

### 18.1 Target Businesses

Potential customer categories include:

- Fashion retailers.
- Jewellery businesses.
- Home décor retailers.
- Independent boutiques.
- Other inventory-based retail businesses.

### 18.2 Configurable Product Attributes

The product architecture should support future industry-specific attributes without requiring a separate application for each retail category.

Potential examples include:

- Clothing sizes and colours.
- Jewellery materials and dimensions.
- Home décor dimensions and finishes.
- Category-specific product attributes.

The existing JSONB variant attribute model provides a flexible foundation.

Future attribute definitions, validation rules and configuration interfaces must be designed and validated before implementation.

### 18.3 SaaS Administration

Future capabilities may include:

- Self-service business onboarding.
- Tenant provisioning.
- Subscription plans.
- Billing.
- Usage limits.
- Workspace administration.
- Integration management.
- Operational monitoring.
- Support tools.

### 18.4 Commercial Readiness

Commercial availability requires:

- Security review.
- Data isolation verification.
- Reliable deployment.
- Backup and recovery procedures.
- Monitoring.
- Support processes.
- Tenant lifecycle management.
- Billing and subscription controls.
- Documentation.
- Operational acceptance.

Commercial SaaS functionality is outside the immediate production inventory foundation scope.

---

## 19. Historical Six-Milestone Implementation Plan

The following section preserves the original six operational workstreams for historical continuity.

These workstreams have been reorganized into the phased roadmap above.

Their presence in the historical plan does not establish implementation completion.

### Historical Milestone 1: Application Foundation

Original objectives:

- Keep the existing dashboard working while extracting shared layout and feature code.
- Centralize frontend API configuration and error handling.
- Add environment validation and database migrations before expanding the schema.
- Add automated tests for core inventory calculations and import safety.

**Current interpretation:** Authentication, business workspaces, tenant-scoped inventory functionality, guarded development tooling and centralized database safety validation have been implemented.

Remaining requirements must be verified during continued codebase gap analysis and production readiness review.

### Historical Milestone 2: Inventory Operations

Original objectives:

- Build a searchable, filterable, sortable and paginated SKU inventory view.
- Verify database columns and opening-balance provenance.
- Define stock movement records.
- Implement transactional stock adjustments.
- Track physical, reserved and available inventory.
- Add idempotency, audit history and reconciliation.
- Avoid unauthorized opening-balance imports and external stock writes.

**Current interpretation:** Inventory search, filtering, pagination and transactional manual adjustments have been implemented.

Manual adjustments include idempotency, audit metadata, concurrency protection and frontend recovery.

Complete stock receipt workflows, movement history interfaces, reservations, separate inventory quantity concepts and reconciliation remain outstanding.

### Historical Milestone 3: Internal Catalogue

Original objectives:

- Define internal product and variant records.
- Maintain SKU mappings.
- Support size, colour, barcode and product status.
- Preserve the Excel workbook during transition.
- Introduce internal catalogue authority only after validation.

The original plan subsequently proposed Product and Variant Image Management as the next development deliverable.

That proposal included:

- Business-scoped image associations.
- Multiple images per product and variant.
- Primary image selection.
- Display ordering.
- Secure manual uploads.
- Private object storage.
- Image metadata and source attribution.
- Backend authorization.
- Frontend image previews.
- Future read-only Shopify image retrieval.
- Image lifecycle management.
- Automated security and tenant-isolation tests.

**Current interpretation:** The foundational product and variant catalogue, creation and listing APIs, product and variant editing APIs and one-to-one inventory linking have been implemented.

Operational catalogue UI, Excel reconciliation, supplier functionality, configurable SKU generation, barcode management and advanced image management remain outstanding.

The historical image management proposal remains documented in detail in development documentation v1.8.

### Historical Milestone 4: Read-Only Channel Integrations

Original objectives:

- Confirm Shopify store details and application setup.
- Implement secure authentication.
- Verify webhooks.
- Support pagination, checkpoints and duplicate-event handling.
- Import and reconcile approved product, variant and order data.
- Avoid unauthorized Shopify inventory modifications.
- Obtain authorized seller API documentation for marketplaces.

**Current interpretation:** Read-only integration remains an appropriate initial verification stage before enabling controlled synchronization.

### Historical Milestone 5: Orders, Fulfillment and Returns

Original objectives:

- Build a unified order view.
- Implement SKU mapping.
- Track reservations.
- Track processing and dispatch.
- Handle cancellations and returns.
- Record auditable inventory movements.
- Respect marketplace-specific fulfillment rules.

**Current interpretation:** Centralized order management remains a core prerequisite for reliable automated multichannel inventory synchronization.

### Historical Milestone 6: Controlled Synchronization and Operations

Original objectives:

- Test channel adapters independently.
- Keep stock writes disabled until approved.
- Add per-channel enablement.
- Implement retries and error queues.
- Introduce reconciliation.
- Add monitoring, backups and restore testing.
- Establish production rollout procedures.

**Current interpretation:** Synchronization reliability and operational controls remain mandatory prerequisites for live integration enablement and the currently approved production cutover strategy.

---

## 20. Engineering Quality and Acceptance Requirements

Every implementation phase must meet appropriate quality standards.

### 20.1 Backend Requirements

- TypeScript type safety.
- Clear service responsibilities.
- Tenant-scoped data access.
- Input validation.
- Transaction safety.
- Idempotency where required.
- Auditable state changes.
- Structured error handling.
- Automated tests.
- Meaningful explanatory comments.
- Reuse of shared domain and infrastructure functionality.
- Explicit database environment safety.

### 20.2 Frontend Requirements

- Clear business workspace context.
- Intuitive navigation.
- Accessible controls.
- Responsive layouts.
- Appropriate loading states.
- Empty states.
- Error handling.
- Permission-aware interfaces.
- Accurate inventory status visibility.
- Safe handling of uncertain mutation outcomes.
- Prevention of accidental duplicate submissions.
- Reusable components and hooks where appropriate.

The frontend should remain clean, modern and suitable for everyday business operations.

### 20.3 Inventory Requirements

- Accurate stock calculations.
- No double deductions.
- No unauthorized negative stock.
- Transactional reservations.
- Correct allocation accounting.
- Safety buffer enforcement.
- Reconciliation.
- Auditability.
- Preservation of source provenance.
- Controlled stock mutation workflows.

### 20.4 Integration Requirements

- Verified authentication.
- Authorized permissions.
- Idempotent processing.
- Retry handling.
- Failure monitoring.
- Reconciliation.
- Controlled enablement.
- Recovery procedures.

### 20.5 Security Requirements

- Tenant isolation.
- Role-based authorization.
- Protected credentials.
- Secure API access.
- Audit logging.
- Database safety.
- Dependency security assessment.
- Production deployment review.

### 20.6 Verification Requirements

Each completed phase should record:

1. Implementation scope.
2. Relevant commits.
3. Automated test results.
4. Manual verification.
5. Database changes.
6. Security considerations.
7. Known limitations.
8. Outstanding work.
9. Acceptance decision.

Historical test results must not be presented as newly executed tests.

Local verification must be distinguished from GitHub Actions verification.

Successful automated tests do not independently establish production readiness.

### 20.7 Git and Delivery Workflow

Implementation should follow the established feature branch workflow.

The expected process is:

1. Create a focused feature branch from the approved main baseline.
2. Implement the agreed scope.
3. Execute relevant automated tests.
4. Complete manual verification where applicable.
5. Run lint and build checks.
6. Update relevant documentation.
7. Review staged changes.
8. Create a pull request.
9. Verify required CI checks.
10. Review and merge.
11. Synchronize the local main branch.

Credentials, environment files and local handoff documentation must not be committed.

Unrelated changes must not be included in feature commits.

### 20.8 Maintainability Requirements

Engineering decisions should prioritize:

- Clear domain boundaries.
- Single responsibility.
- Reusable validation.
- Consistent API contracts.
- Minimal necessary abstractions.
- Meaningful code comments.
- Incremental database evolution.
- Avoidance of duplicate business logic.
- Avoidance of premature optimization.
- Operational simplicity.

Existing functionality must be inspected before introducing replacement components.

Refactoring should address a demonstrated requirement, defect or maintainability concern rather than unnecessarily delay operational delivery.

---

## 21. Immediate Next Engineering Actions

### Action 1: Complete the Operational Inventory Milestone

Finalize the current feature branch:

`feature/operational-inventory-adjustments`

Remaining activities:

- Complete implementation documentation updates.
- Review repository changes.
- Stage intended files.
- Review staged changes.
- Create the feature commit.
- Create the pull request.
- Verify all configured GitHub Actions jobs.
- Confirm fresh PostgreSQL initialization.
- Review and merge.
- Synchronize local main.

Do not represent the milestone as merged until merge acceptance is confirmed.

### Action 2: Verify the Merged Baseline

After merge, confirm:

- The latest main commit.
- Clean working tree.
- Protected database boundaries.
- Isolated integration-test configuration.
- Current migration sequence.
- Accepted CI results.
- Known operational limitations.

The current local checkpoint records 13 migrations and 1,308 passing automated tests.

These results must not be presented as a new post-merge test run.

### Action 3: Inspect the Latest Workbook and Importer

Use the most recently updated authoritative SKU workbook.

Inspect its actual:

- Sheets.
- Headings.
- Row types.
- SKU conventions.
- Stock fields.
- Product and variant relationships.
- Barcode information.
- Supplier and vendor entries.

Review the existing opening-balance importer and catalogue and inventory schemas.

Do not assume a prior workbook snapshot is current.

### Action 4: Define and Implement Read-Only Reconciliation

Specify:

- Tenant-scoped matching rules.
- Deterministic dry-run output.
- Quantity discrepancy categories.
- Invalid-row reporting.
- Duplicate detection.
- Source provenance.
- Mapping version.
- Review and approval gates.

Implement the initial reconciliation workflow without stock writes.

Confirm no writes to the protected database or external sales channels.

### Action 5: Complete Operational Catalogue and Supplier Workflows

Prioritize functionality required to replace actual workbook operations.

Potential implementation slices include:

- Catalogue administration UI.
- Supplier records.
- Supplier associations.
- Stock receipts.
- Inventory movement history.
- Controlled reconciliation discrepancy review.

Reuse existing product and variant editing APIs and manual inventory transaction infrastructure.

Keep configurable SKU generation, barcode printing and other enhancements appropriately prioritized according to operational need.

### Action 6: Establish the Production Readiness Plan

Define:

- Minimum operational functionality.
- Production environment architecture.
- Database access controls.
- Dependency security remediation.
- Backup and restore procedures.
- Monitoring.
- Authorization review.
- Operational recovery.
- Acceptance criteria.

Evaluate whether a staged workbook replacement can be safely introduced before full automated multichannel synchronization.

Any revised production scope or cutover prerequisites require explicit approval.

### Action 7: Plan Controlled Cutover

Define:

- Approved workbook snapshot.
- Final reconciliation.
- Operational transition window.
- Backup.
- Rollback and recovery.
- Operational acceptance.
- Explicit authorization.

Shopify and marketplace inventory writes remain disabled until separately approved.

---

## 22. Documentation and Architecture References

### 22.1 Current Development Documentation

`docs/development-documentation_v1.9.md`

**Status:** Latest recorded merged versioned development documentation.

Merged into `main` through the catalogue documentation milestone in PR #18 (`a2babad`).

### 22.2 Next Development Documentation

`docs/development-documentation_v2.0.md`

**Status:** Planned as part of the current operational inventory milestone documentation update.

The next version should document:

- Product and variant editing milestones.
- Operational inventory adjustment API.
- Transaction and idempotency architecture.
- Inventory movement audit fields.
- Frontend adjustment workflows.
- Interrupted-request recovery.
- Cross-tab coordination.
- Shared asynchronous resource handling.
- Centralized database safety validation.
- Dependency security remediation.
- Migration sequence.
- Automated and manual verification.
- Expanded CI workflow.
- Known limitations.
- Remaining production readiness requirements.
- Updated immediate engineering priorities.

Version v1.9 must be preserved.

### 22.3 Historical Documentation

- `docs/development-documentation_v1.8.md`
- `docs/development-documentation_v1.7.md`
- `docs/development-documentation_v1.6.md`
- `docs/development-documentation_v1.5.md`
- Earlier versioned development documentation.

Development documentation v1.7 was merged into `main` through PR #13 (`efc1289`).

Development documentation v1.8 preserves the historical image management proposal and approved architecture direction.

Sections 22 through 25 of v1.8 contain the approved product direction, inventory architecture, multichannel order processing strategy, Excel migration approach and proposed SaaS roadmap.

Historical documentation must be preserved.

### 22.4 Architecture Decisions

- `docs/architecture/decisions/ADR-001-inventory-source-of-truth.md`
- `docs/architecture/decisions/ADR-002-tenant-scoped-sku-identifiers.md`
- `docs/architecture/decisions/ADR-003-authentication-and-business-authorization.md`

Existing architecture decisions must not be silently rewritten.

If the approved future inventory authority or implementation architecture requires additional decisions, they should be recorded through new or explicitly reviewed ADRs.

---

## 23. Final Delivery Boundaries

This implementation plan defines the approved development direction and records the current engineering checkpoint.

It does not authorize production deployment, protected database changes, live inventory synchronization or inventory authority transfer.

The following restrictions remain mandatory:

1. The Excel SKU workbook remains authoritative until approved cutover.
2. The protected `fimonaa_commerce` database must not be modified without explicit authorization.
3. Integration tests must use the isolated test database.
4. Development fixtures must remain separate from real inventory.
5. Shopify and marketplace stock writes must remain disabled until approved.
6. Channel integrations must use authorized capabilities.
7. Tenant isolation must be preserved.
8. Inventory operations must be auditable.
9. Production cutover requires validation, reconciliation and operational approval.
10. Planned functionality must not be represented as implemented.
11. Locally verified functionality must not be represented as merged before acceptance.
12. Historical inventory quantities must not override newer authoritative workbook values.
13. Dependency security and production deployment requirements must be satisfied.
14. Existing architecture and business logic must be reused wherever appropriate.

**Current engineering priority:** Safely replace Fimonaa India's authoritative master SKU workbook with a reliable operational Commerce Hub.

**Current implementation milestone:** Operational Inventory Adjustments.

**Current milestone status:** Implementation and local verification completed. CI and merge acceptance pending.

**Latest local automated verification:** 1,308 passing tests.

**Immediate next activity:** Complete the operational inventory feature delivery, followed by workbook mapping and read-only reconciliation using a current, verified source workbook.

**Initial production business:** Fimonaa India.

**Subsequent business:** Fimonaa Finland.

**Long-term direction:** A configurable, reliable and commercially viable multitenant retail operations SaaS.

---

**Fimonaa Commerce Hub**

One inventory. Every sales channel. Complete control.

**Implementation Plan Status:** Updated following local implementation and verification of the operational inventory adjustment milestone.

**Updated:** 20 December 2026.

**Production readiness:** Not production ready.
