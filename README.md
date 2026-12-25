# Secure University e-Store

## Project Information
- **Course:** Secure Electronic Commerce (SEC 906425)
- **University:** Al al-Bayt University
- **Semester:** First Semester 2026/2027
- **Group:** 1
- **Milestones:** M1–M4
- **Project Type:** Secure University E-Commerce Platform

## Team Members
1. Retaj Thaer Mahmoud Safi (رتاج ثائر محمود صافي)
2. Layan Ahmad Abdullah Al-Barmawi (ليان أحمد عبدالله البرماوي)

## Project Overview
The Secure University e-Store is a university e-commerce platform supporting customer shopping and vendor product management. Customers can browse products, manage carts, place orders, complete simulated payments, and submit reviews. Vendors manage products and inventory. Store administrators manage platform operations and product approvals. Security auditors have read-only access to audit records and security-related information.

The project was developed in four milestones, covering requirements and architecture, functional implementation, security testing and hardening, and final security controls and validation.

## Technology Stack
- **Backend:** Node.js 22, Express
- **Frontend:** React and Vite
- **Database:** MySQL 8.4
- **API Documentation:** OpenAPI 3.0.3
- **Deployment:** Docker Compose
- **Reverse Proxy:** Nginx
- **Payment Simulation:** PayLab
- **Email Testing:** Mailpit

## Main Features
### Customer
- Account registration and login.
- Product browsing and catalogue access.
- Shopping cart management and order placement.
- Simulated payment checkout and order status tracking.
- Product reviews and password reset.

### Vendor
- Vendor account functionality.
- Product management and inventory operations.
- Product submission for administrative approval.
- Multi-factor authentication (TOTP).

### Store Administrator
- Administrative product review and approval.
- Product publishing and status management.
- Vendor administration.
- Multi-factor authentication (TOTP).

### Security Auditor
- Read-only access to audit records.
- Restricted access to administrative operations.
- Access to security-related audit information.

## Security Controls
The application includes:
- Session-based authentication and role-based authorization.
- HTTP-only session cookies and CSRF protection for applicable state-changing requests.
- Password hashing, login rate limiting, and account lockout controls.
- TOTP multi-factor authentication for vendor and store-administrator accounts.
- Single-use, expiring password-reset tokens.
- Server-side order totals and validation of order/payment state.
- PayLab webhook HMAC-SHA256 signature verification, timestamp freshness checks, duplicate-event protection, and amount/currency validation.
- Timing-safe comparison for internal service-token validation.
- Audit logging for security-relevant events.
- Controlled internal service communication and Nginx reverse-proxy routing.

No payment card number or CVV is stored by the application. Payments are simulated through PayLab.

## Database and Seed Data
The development database contains demonstration data for functional and security testing. The verified baseline includes 100 customers, 10 vendors, 1 store administrator, 1 security auditor, 201 products, 302 orders, 400 reviews, and 10 coupons. Counts can change when test records are created during validation.

Product names and descriptions include generated demonstration data and are not intended to represent a commercial catalogue.

## Repository Structure
```text
Secure-University-eStore/
├── api/
│   └── openapi.yaml
├── app/
│   ├── src/
│   │   ├── config/
│   │   └── routes/
│   ├── package.json
│   └── package-lock.json
├── db/
│   ├── 01_schema.sql
│   ├── 02_seed.js
│   └── ...
├── frontend/
│   ├── src/
│   ├── Dockerfile
│   └── nginx.conf
├── proxy/
├── docs/
│   ├── M1/
│   ├── M2/
│   └── M4/
├── evidence/
│   ├── burp/
│   └── M4/
│       ├── execution/
│       └── zap/
├── tests/
│   └── M4/
├── contribution/
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

## Setup and Execution
### Prerequisites
- Docker Desktop with Docker Compose.
- Git.

### Configuration
1. Clone the repository.
2. Create a local `.env` file from `.env.example`.
3. Set the required database, session, internal-service, payment, and encryption secrets using the variable names documented in `.env.example`.
4. Keep `.env` private. Do not commit credentials, encryption keys, or production secrets.

### Start the Application
Run from the repository root:
```powershell
docker compose up -d --build
```

Check service status:
```powershell
docker compose ps
```

The application is accessed through the Nginx reverse proxy at `http://localhost:8080`.

### Local Services
| Component | Local Address |
|---|---|
| Application | http://localhost:8080 |
| API Health | http://localhost:8080/api/v1/health |
| Database Health | http://localhost:8080/api/v1/health/database |
| Mailpit | http://localhost:8025 |

## Functional and Security Testing
The project was functionally verified in the local Docker environment. M3 security testing was performed in the authorized local LAB and secure application. M4 added payment-integrity protections, account-takeover protections, automated security-control checks, and a ZAP comparison between the LAB and secure deployment.

### M4 Validation Results
- **T10 – Order/payment integrity: PASS.** Negative quantities and invalid coupons were rejected; client-supplied price/total tampering was ignored; a valid payment was verified and the associated order reached PAID.
- **T11 – Webhook security: PASS.** Forged signatures, duplicate events, stale timestamps, and incorrect payment amounts were rejected.
- **T12a – Login protection: PASS.** Account and IP rate limits and account lockout behavior were verified.
- **T12b – MFA and password reset: PASS.** TOTP verification is required for vendor and store-administrator accounts; reset tokens are expiring and single-use, with reuse and expired-token attempts rejected.
- **T13 – ZAP comparison: PASS.** LAB and secure deployment scans were completed and their reports and alert data were saved under `evidence/M4/zap/`.

Automated source-level security tests:
```powershell
npm --prefix app test
```

Dependency audit:
```powershell
npm --prefix app audit --omit=dev
```
The recorded production dependency audit reported zero vulnerabilities at the time of testing. The automated tests are source-level regression/security-control tests; they should not be interpreted as a complete end-to-end test suite.

### M4 Evidence
- `evidence/M4/execution/M4_Execution_Record.txt` – execution summary for T10–T13.
- `evidence/M4/zap/M4_ZAP_LAB_Report.html` – LAB scan report.
- `evidence/M4/zap/M4_ZAP_Report.html` – secure deployment scan report.
- `evidence/M4/zap/M4_ZAP_Comparison.txt` – scan comparison.
- `evidence/M4/zap/` – associated JSON alert data and ZAP configuration.
- `tests/M4/security-controls.test.js` – automated security-control tests.
- `docs/M4/M4_FinalReport.pdf` – M4 final report.
- `contribution/Individual_Contributions.pdf` – individual contributions report.

### ZAP Notes and Residual Items
The recorded ZAP scans reported no High alerts in either scan. The secure scan still reported Medium Content Security Policy findings, including a `style-src unsafe-inline` finding and a CSP Report-Only header finding. These findings should be reviewed and addressed where feasible. A separate SRI verification record is not included in the current evidence set; therefore, this README does not claim that SRI validation is complete. ZAP results are automated scan observations, not proof that the application is free of vulnerabilities.

## Security Testing Scope
Security testing and remediation addressed:
- Broken access control and IDOR.
- Stored, reflected, and DOM-based Cross-Site Scripting (XSS).
- Cross-Site Request Forgery (CSRF).
- XML External Entity (XXE) processing.
- Server-Side Request Forgery (SSRF).
- Mass assignment and API security weaknesses.
- Clickjacking and security-header configuration.
- Order price tampering and payment callback/webhook forgery.
- Login abuse, account lockout, MFA, and password-reset token misuse.

M3 vulnerability details and security-test results are documented in the M3 deliverables and supported by `evidence/burp/`. M4 reports and scan evidence are stored under `docs/M4/` and `evidence/M4/`.

## Project Status
**M1–M4 implementation and validation activities are complete.** M4 validation records include passing results for T10, T11, T12a, T12b, and T13, plus six passing automated tests and a production dependency audit reporting zero vulnerabilities at the time of execution.

The final repository should be reviewed to ensure all required documents and evidence are present and that the final Git commit, push, and `FINAL` tag reflect the reviewed submission state.

## Safety Notice
This project is intended for educational use. Security testing must only be conducted against systems owned by the group or for which explicit authorization has been granted. LAB demonstrations must remain isolated from production services and real user data.
