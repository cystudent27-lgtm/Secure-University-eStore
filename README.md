# Secure University e-Store

## Project Information

- **Course:** Secure Electronic Commerce (SEC 906425)
- **University:** Al al-Bayt University
- **Semester:** First Semester 2026/2027
- **Group:** 1
- **Milestone:** M3 – Security Testing and Hardening
- **Project Type:** Secure University E-Commerce Platform

## Team Members

1. رتاج ثائر محمود صافي
2. ليان أحمد عبدالله البرماوي

## Project Overview

The Secure University e-Store is a university e-commerce platform supporting customer shopping and vendor product management.

Customers can browse products, manage shopping carts, place orders, complete simulated payments, and submit product reviews. Vendors can manage their products and inventory. Store administrators manage platform operations and product approvals. Security auditors have read-only access to audit records and security-related information.

The application was implemented with security controls integrated into its authentication, session management, API, payment, and administrative workflows.

## Technology Stack

- **Backend:** Node.js 22, Express
- **Frontend:** React and Vite
- **Database:** MySQL 8.4
- **API Documentation:** OpenAPI 3.0.3
- **Deployment:** Docker Compose
- **Reverse Proxy:** Nginx
- **Payment Simulation:** PayLab
- **Email Testing:** Mailpit
- **Internal Service:** Internal service for controlled backend communication

## Main Features

### Customer
- Account registration and login.
- Product browsing and catalogue access.
- Shopping cart management.
- Order placement and order status tracking.
- Simulated payment checkout.
- Product reviews.
- Password reset workflow.

### Vendor
- Vendor account functionality.
- Product management and inventory operations.
- Product submission for administrative approval.

### Store Administrator
- Administrative product review and approval.
- Product publishing and status management.
- Vendor administration.

### Security Auditor
- Read-only access to audit records.
- Restricted access to administrative operations.
- Access to security-related audit information.

## Security Controls

The implementation includes security measures such as:

- Session-based authentication.
- Role-based authorization.
- HTTP-only session cookies.
- CSRF protection for applicable state-changing requests.
- Password hashing.
- Secure handling and verification of payment webhook signatures using HMAC.
- Timing-safe signature comparison.
- Audit logging for administrative actions.
- Controlled internal service communication.
- Database connection configuration with optional SSL support.
- Reverse proxy routing through Nginx.

No payment card number or CVV is stored by the application. Payments are simulated through PayLab.

## Database and Seed Data

The development database is populated with sample data for functional testing.

The verified seed data includes:

- 100 customers.
- 10 vendors.
- 1 security auditor.
- 200 products.
- 301 orders.
- 404 order items.
- 400 reviews.
- 10 coupons.

Product names and descriptions include generated demonstration data for development and security testing. They are not intended to represent a final commercial product catalogue.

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
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

## Setup and Execution

### Prerequisites

- Docker Desktop.
- Docker Compose.
- Git.

### Configuration

1. Clone the repository.
2. Create a local `.env` file based on `.env.example`.
3. Configure the required database, session, internal-service, and PayLab secrets.
4. Do not commit the local `.env` file or expose production secrets.

### Start the Application

Run the following command from the project root:

```powershell
docker compose up -d --build
```

Check service status:

```powershell
docker compose ps
```

### Local Services

| Component | Local Address |
|---|---|
| Application | http://localhost:8080 |
| API Health | http://localhost:8080/api/v1/health |
| Database Health | http://localhost:8080/api/v1/health/database |
| Mailpit | http://localhost:8025 |

The application is accessed through the Nginx reverse proxy.

## Functional and Security Testing

Functional verification was performed in the local Docker environment. M3 security testing was also completed in the authorized local LAB and secure application.

The verified scenarios include:

- Application and database health checks.
- Product catalogue retrieval.
- Customer authentication and session handling.
- CSRF-protected requests.
- Role-based access restrictions.
- Customer cart and order workflow.
- Simulated PayLab checkout and payment webhook verification.
- Vendor product submission and administrative approval.
- Security auditor access restrictions and audit log retrieval.
- Password reset email delivery through Mailpit.
- Frontend production build.

M3 security test results are recorded in M3_SecurityTests.xlsx. Vulnerability details and remediation are documented in M3_Vulnerabilities.pdf, with supporting evidence under evidence/burp/ and authorized PoCs under lab/pocs/.

## Security Testing Scope

The project addresses common web application security risks, including:

- Cross-Site Scripting (XSS).
- Cross-Site Request Forgery (CSRF).
- Server-Side Request Forgery (SSRF).
- Broken access control.
- API security weaknesses.
- Payment callback forgery.
- Session management weaknesses.
- Price tampering.

All security experiments are restricted to the group's authorized local environment.

## Project Status

**M3 – Security Testing and Hardening**

The application services, database, frontend, payment simulation, reverse proxy, and supporting development services have been implemented and functionally verified in the local environment.

M3 covers security testing and remediation for IDOR, stored/reflected/DOM XSS, CSRF, XXE, SSRF, mass assignment, API reconnaissance, and clickjacking. All experiments are restricted to the authorized local environment. See lab/README_SAFETY.md before running LAB demonstrations. M4 final assessment and documentation remain separate deliverables.

## Safety Notice

This project is intended for educational use. Security testing must only be conducted against systems owned by the group or for which explicit authorization has been granted.