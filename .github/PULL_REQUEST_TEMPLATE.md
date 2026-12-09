## Summary

<!-- Describe what this PR changes and why. -->

## Related Issue

<!-- Link any related issue, e.g. Closes #123 -->

## Type of Change

- [ ] Bug fix (non-breaking change fixing an issue)
- [ ] New feature (non-breaking change adding functionality)
- [ ] Breaking change (API, STOMP, or DSL contract change)
- [ ] Documentation / DevOps / Chore

## Verification Checklist

- [ ] Backend: `./gradlew test jacocoTestCoverageVerification --no-daemon` passes (if `apps/server` touched)
- [ ] Frontend: `npm run typecheck`, `npm run lint`, and `npm run test:run` pass (if `apps/web` touched)
- [ ] Contract Parity: `docs/openapi.yaml` and `apps/web/src/types/hexscript.ts` updated if API/DTOs changed
- [ ] No secrets, `.env` files, or build artifacts included
