# RB Financeiro Site — publication scope

On 2026-10-08 the user authorized publication of the completed work and future requested changes directly to this project's production environment. Do not request deployment approval again for normal, tested changes within this scope unless a newer user instruction supersedes this authorization.

- Repository: `DiogoRibeiroBarros/rbfinanceirosite`; Git remote `origin`.
- Production Worker: `rbfinanceirosite-api` on the already configured Cloudflare account.
- Production D1: `rbfinanceiro-prod`, UUID `34f15c8c-f3c6-44e2-9200-34f7686b29e5`.
- Preserve existing remote variables and secrets; deploy using the installed Wrangler and `--keep-vars --strict` after validation.
- Run the existing checks before publication, inspect pending migrations, and verify production after deploying. The integration suite creates synthetic accounts and is restricted to localhost: do not point it at production.
- Additive migrations required by requested features are authorized. Do not erase financial bases, reset databases, revoke real customer access merely for tests, rotate credentials, or change billing/paid resources without specific authorization.
- Requests to explain, diagnose, or review remain read-only unless the user also asks for implementation.
- This authority does not extend to unrelated repositories, the desktop application, or the separate licensing Worker. Preserve official branding and unrelated user changes.
- Record the deployed version, migration outcome and unresolved validation gaps. Never claim physical APK testing unless performed on a real device.
