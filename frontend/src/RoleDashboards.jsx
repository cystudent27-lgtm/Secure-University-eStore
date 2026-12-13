
import { useCallback, useEffect, useState } from "react";

const panelStyle = {
  background: "#fffaf8",
  border: "1px solid #efdee3",
  borderRadius: "18px",
  padding: "24px",
  marginBottom: "22px",
};

const buttonStyle = {
  border: "1px solid #efdee3",
  borderRadius: "9px",
  padding: "9px 14px",
  cursor: "pointer",
  background: "#fff",
  color: "#63374c",
  fontWeight: 600,
};

const primaryStyle = {
  ...buttonStyle,
  background: "#9f4564",
  color: "#fff",
  borderColor: "#9f4564",
};

function Message({ children, error = false }) {
  if (!children) return null;

  return (
    <p
      role={error ? "alert" : "status"}
      style={{
        color: error ? "#a32645" : "#63374c",
        background: error ? "#fff0f2" : "#f9e9ed",
        padding: "12px 15px",
        borderRadius: "10px",
      }}
    >
      {children}
    </p>
  );
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: "include",
    ...options,
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.message || "The request could not be completed.");
  }

  return data;
}

async function getCsrfToken() {
  const data = await requestJson("/api/v1/csrf-token");
  return data.csrfToken;
}

function AdminDashboard() {
  const [applications, setApplications] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [vendorData, productData] = await Promise.all([
        requestJson("/api/v1/admin/vendors/pending"),
        requestJson("/api/v1/admin/products/pending"),
      ]);

      setApplications(vendorData.applications || []);
      setProducts(productData.products || []);
    } catch (err) {
      setError(err.message || "Unable to load the administrator dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function reviewVendor(vendorId, decision) {
    const key = `vendor-${vendorId}`;
    setBusy(key);
    setMessage("");
    setError("");

    try {
      const token = await getCsrfToken();

      await requestJson(
        `/api/v1/admin/vendors/${vendorId}/approval`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": token,
          },
          body: JSON.stringify({ decision }),
        }
      );

      setMessage(
        `Vendor application ${decision.toLowerCase()} successfully.`
      );

      await loadDashboard();
    } catch (err) {
      setError(err.message || "Unable to review vendor application.");
    } finally {
      setBusy("");
    }
  }

  async function changeProductStatus(productId, product_status) {
    const key = `product-${productId}`;
    setBusy(key);
    setMessage("");
    setError("");

    try {
      const token = await getCsrfToken();

      await requestJson(
        `/api/v1/admin/products/${productId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": token,
          },
          body: JSON.stringify({ product_status }),
        }
      );

      setMessage(
        `Product ${productId} status changed to ${product_status}.`
      );

      await loadDashboard();
    } catch (err) {
      setError(err.message || "Unable to update product status.");
    } finally {
      setBusy("");
    }
  }

  return (
    <section style={{ ...panelStyle, margin: "28px auto", maxWidth: "1100px" }}>
      <div className="section-heading">
        <div>
          <span className="section-kicker">STORE MANAGEMENT</span>
          <h2>
            Administrator <em>dashboard.</em>
          </h2>
          <p>Review vendor applications and manage product publication.</p>
        </div>
      </div>

      <Message>{message}</Message>
      <Message error>{error}</Message>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button
          type="button"
          style={buttonStyle}
          onClick={loadDashboard}
          disabled={loading}
        >
          {loading ? "Refreshing..." : "Refresh dashboard"}
        </button>
      </div>

      <div style={{ marginTop: "25px" }}>
        <span className="section-kicker">VENDOR APPROVAL</span>
        <h3>Pending vendor applications ({applications.length})</h3>

        {loading ? (
          <p>Loading applications...</p>
        ) : applications.length === 0 ? (
          <p>No pending vendor applications.</p>
        ) : (
          applications.map((vendor) => (
            <article
              key={vendor.vendor_id}
              style={{
                ...panelStyle,
                background: "#fff",
                marginTop: "14px",
              }}
            >
              <h4>{vendor.store_name}</h4>
              <p>{vendor.store_description || "No store description."}</p>
              <p>
                <strong>Applicant:</strong> {vendor.full_name}
              </p>
              <p>
                <strong>Email:</strong> {vendor.email}
              </p>
              <p>
                <strong>Vendor ID:</strong> {vendor.vendor_id}
              </p>

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  style={primaryStyle}
                  disabled={busy === `vendor-${vendor.vendor_id}`}
                  onClick={() =>
                    reviewVendor(vendor.vendor_id, "APPROVED")
                  }
                >
                  Approve
                </button>

                <button
                  type="button"
                  style={buttonStyle}
                  disabled={busy === `vendor-${vendor.vendor_id}`}
                  onClick={() =>
                    reviewVendor(vendor.vendor_id, "REJECTED")
                  }
                >
                  Reject
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      <div style={{ marginTop: "32px" }}>
        <span className="section-kicker">PRODUCT MODERATION</span>
        <h3>Products awaiting review ({products.length})</h3>

        {loading ? (
          <p>Loading products...</p>
        ) : products.length === 0 ? (
          <p>No products are waiting for review.</p>
        ) : (
          products.map((product) => (
            <article
              key={product.product_id}
              style={{
                ...panelStyle,
                background: "#fff",
                marginTop: "14px",
              }}
            >
              <h4>{product.product_name}</h4>
              <p>{product.description || "No description."}</p>
              <p>
                <strong>Price:</strong> JOD{" "}
                {Number(product.price).toFixed(2)}
              </p>
              <p>
                <strong>Vendor:</strong> {product.store_name}
              </p>
              <p>
                <strong>Category:</strong> {product.category_name}
              </p>
              <p>
                <strong>Product ID:</strong> {product.product_id}
              </p>

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  style={primaryStyle}
                  disabled={busy === `product-${product.product_id}`}
                  onClick={() =>
                    changeProductStatus(product.product_id, "PUBLISHED")
                  }
                >
                  Publish
                </button>

                <button
                  type="button"
                  style={buttonStyle}
                  disabled={busy === `product-${product.product_id}`}
                  onClick={() =>
                    changeProductStatus(product.product_id, "UNPUBLISHED")
                  }
                >
                  Unpublish
                </button>

                <button
                  type="button"
                  style={buttonStyle}
                  disabled={busy === `product-${product.product_id}`}
                  onClick={() =>
                    changeProductStatus(product.product_id, "SUSPENDED")
                  }
                >
                  Suspend
                </button>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}

function AuditorDashboard() {
  const [logs, setLogs] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [logData, eventData] = await Promise.all([
        requestJson("/api/v1/auditor/audit-logs"),
        requestJson("/api/v1/auditor/security-events"),
      ]);

      setLogs(logData.logs || []);
      setEvents(eventData.events || []);
    } catch (err) {
      setError(err.message || "Unable to load security records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <section style={{ ...panelStyle, margin: "28px auto", maxWidth: "1100px" }}>
      <div className="section-heading">
        <div>
          <span className="section-kicker">SECURITY OVERSIGHT</span>
          <h2>
            Security <em>auditor.</em>
          </h2>
          <p>Review administrator activity and recorded security events.</p>
        </div>
      </div>

      <Message error>{error}</Message>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button
          type="button"
          style={buttonStyle}
          onClick={loadDashboard}
          disabled={loading}
        >
          {loading ? "Refreshing..." : "Refresh records"}
        </button>
      </div>

      <div style={{ marginTop: "25px" }}>
        <span className="section-kicker">ADMINISTRATIVE ACTIVITY</span>
        <h3>Audit logs ({logs.length})</h3>

        {loading ? (
          <p>Loading audit logs...</p>
        ) : logs.length === 0 ? (
          <p>No audit records found.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {["Admin", "Action", "Entity", "Reason", "Date"].map(
                    (heading) => (
                      <th
                        key={heading}
                        style={{
                          textAlign: "left",
                          padding: "12px",
                          borderBottom: "1px solid #efdee3",
                        }}
                      >
                        {heading}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.audit_id}>
                    <td style={{ padding: "12px" }}>{log.admin_name}</td>
                    <td style={{ padding: "12px" }}>{log.action}</td>
                    <td style={{ padding: "12px" }}>
                      {log.entity_type} #{log.entity_id}
                    </td>
                    <td style={{ padding: "12px" }}>{log.reason}</td>
                    <td style={{ padding: "12px" }}>
                      {log.created_at
                        ? new Date(log.created_at).toLocaleString()
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div style={{ marginTop: "32px" }}>
        <span className="section-kicker">SECURITY MONITORING</span>
        <h3>Security events ({events.length})</h3>

        {loading ? (
          <p>Loading security events...</p>
        ) : events.length === 0 ? (
          <p>No security events have been recorded.</p>
        ) : (
          <div style={{ display: "grid", gap: "12px" }}>
            {events.map((event, index) => (
              <article
                key={event.event_id || event.security_event_id || index}
                style={{
                  ...panelStyle,
                  background: "#fff",
                  margin: 0,
                }}
              >
                {Object.entries(event).map(([key, value]) => (
                  <p key={key} style={{ overflowWrap: "anywhere" }}>
                    <strong>{key.replaceAll("_", " ")}:</strong>{" "}
                    {value == null ? "—" : String(value)}
                  </p>
                ))}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export { AdminDashboard, AuditorDashboard };
