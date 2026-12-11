
const http = require("http");
const crypto = require("crypto");

const HOST = "0.0.0.0";
const PORT = Number(process.env.PORT || 4100);

const INTERNAL_URL =
  process.env.BACKEND_INTERNAL_URL ||
  "http://estore-app-m2:3000/internal/payment";

const WEBHOOK_URL =
  process.env.BACKEND_WEBHOOK_URL ||
  "http://estore-app-m2:3000/api/v1/payments/webhook";

const INTERNAL_TOKEN = process.env.INTERNAL_SERVICE_TOKEN;
const WEBHOOK_SECRET = process.env.PAYLAB_WEBHOOK_SECRET;

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

async function readBody(req) {
  let body = "";

  for await (const chunk of req) {
    body += chunk;

    if (body.length > 10000) {
      throw new Error("Request body too large.");
    }
  }

  return JSON.parse(body);
}

async function getPayment(reference) {
  if (!INTERNAL_TOKEN) {
    throw new Error("Internal service token is not configured.");
  }

  const url = new URL(INTERNAL_URL);
  url.searchParams.set("reference", reference);

  const response = await fetch(url, {
    method: "GET",
    headers: {
      "X-Internal-Service-Token": INTERNAL_TOKEN
    },
    signal: AbortSignal.timeout(10000)
  });

  const result = await response.json();

  if (!response.ok || !result.success || !result.payment) {
    throw new Error(result.message || "Payment verification failed.");
  }

  return result.payment;
}

async function completePayment(reference, status) {
  if (!WEBHOOK_SECRET) {
    throw new Error("PayLab webhook secret is not configured.");
  }

  const payment = await getPayment(reference);

  if (!["SUCCESS", "FAILED"].includes(status)) {
    throw new Error("Invalid payment status.");
  }

  const eventId = `PAYLAB-${crypto.randomUUID()}`;

  const payload = {
    event_id: eventId,
    payment_reference: payment.payment_reference,
    order_id: Number(payment.order_id),
    amount: Number(payment.amount),
    currency: payment.currency,
    status
  };

  const rawBody = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));

  const signature = crypto
    .createHmac("sha256", WEBHOOK_SECRET)
    .update(Buffer.from(rawBody, "utf8"))
    .digest("hex");

  const response = await fetch(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-PayLab-Signature": signature,
      "X-PayLab-Timestamp": timestamp,
      "X-PayLab-Event-Id": eventId
    },
    body: rawBody,
    signal: AbortSignal.timeout(15000)
  });

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(result.message || "Backend rejected payment notification.");
  }

  return result;
}

function checkoutPage(reference, payment) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PayLab Secure Checkout</title>
<style>
body {
  font-family: Arial, sans-serif;
  background: #f8edf1;
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
}
.card {
  background: white;
  width: min(420px, 88%);
  padding: 32px;
  border-radius: 18px;
  box-shadow: 0 12px 40px #63374c20;
  text-align: center;
}
h1 { color: #63374c; }
.amount {
  font-size: 30px;
  font-weight: bold;
  margin: 24px 0;
  color: #9f4564;
}
button {
  width: 100%;
  padding: 14px;
  margin-top: 12px;
  border: 0;
  border-radius: 9px;
  font-size: 16px;
  cursor: pointer;
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.success { background: #9f4564; color: white; }
.failure { background: #eee; color: #422b36; }
#message { margin-top: 20px; }
</style>
</head>
<body>
<div class="card">
  <h1>PayLab</h1>
  <p>Secure hosted test checkout</p>
  <div class="amount">${escapeHtml(payment.amount)} ${escapeHtml(payment.currency)}</div>
  <p>Order #${escapeHtml(payment.order_id)}</p>
  <p>Payment reference:</p>
  <small>${escapeHtml(reference)}</small>

  <button class="success" onclick="complete('SUCCESS')">
    Simulate Successful Payment
  </button>

  <button class="failure" onclick="complete('FAILED')">
    Simulate Failed Payment
  </button>

  <p id="message"></p>
</div>

<script>
async function complete(status) {
  const message = document.getElementById("message");
  const buttons = document.querySelectorAll("button");

  buttons.forEach(button => button.disabled = true);
  message.textContent = "Processing payment...";

  try {
    const response = await fetch("/paylab/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reference: ${JSON.stringify(reference)},
        status
      })
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Payment failed.");
    }

    message.textContent = status === "SUCCESS"
      ? "Payment completed successfully."
      : "Payment was declined.";

  } catch (error) {
    message.textContent = error.message;
    buttons.forEach(button => button.disabled = false);
  }
}
</script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/health") {
    return sendJson(res, 200, {
      success: true,
      service: "PayLab",
      status: "healthy"
    });
  }

  if (req.method === "GET" && url.pathname === "/checkout") {
    const reference = url.searchParams.get("reference");

    if (!reference || reference.length > 100) {
      return sendJson(res, 400, {
        success: false,
        message: "Invalid payment reference."
      });
    }

    try {
      const payment = await getPayment(reference);

      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      });

      return res.end(checkoutPage(reference, payment));
    } catch (error) {
      return sendJson(res, 400, {
        success: false,
        message: error.message
      });
    }
  }

  if (req.method === "POST" && url.pathname === "/complete") {
    try {
      const body = await readBody(req);

      if (
        typeof body.reference !== "string" ||
        body.reference.length < 1 ||
        body.reference.length > 100 ||
        !["SUCCESS", "FAILED"].includes(body.status)
      ) {
        return sendJson(res, 400, {
          success: false,
          message: "Invalid payment request."
        });
      }

      const result = await completePayment(
        body.reference,
        body.status
      );

      return sendJson(res, 200, {
        success: true,
        message: "Payment notification accepted.",
        result
      });
    } catch (error) {
      console.error("PayLab payment error:", error.message);

      return sendJson(res, 400, {
        success: false,
        message: error.message
      });
    }
  }

  return sendJson(res, 404, {
    success: false,
    message: "Not found."
  });
});

server.listen(PORT, HOST, () => {
  console.log(`PayLab service running on ${HOST}:${PORT}`);
});
