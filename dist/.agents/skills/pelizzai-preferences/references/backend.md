# Backend-specific rules

Read when the task touches a backend: routes, services, business rules, integrations, persistence.

- Validate input, types, contracts, authorization, error handling, and side effects. The diff's security review belongs to the `pelizzai-security` overlay; here lives the writing default, which holds even when the overlay is not triggered.
- Define limits, timeouts, failure handling, and observability for external integrations when the context requires it.
- Guarantee idempotency in critical operations subject to retry, duplication, or reprocessing.
- Update tests for changed routes, services, or business rules when a test infrastructure is available.
