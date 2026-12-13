
import { useEffect, useState } from "react";

function ResetPassword() {
  const [csrfToken, setCsrfToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);

  const token = new URLSearchParams(window.location.search).get("token");

  useEffect(() => {
    async function initialize() {
      try {
        const response = await fetch("/api/v1/csrf-token", {
          credentials: "include",
        });
        const data = await response.json();

        if (!response.ok || !data.csrfToken) {
          throw new Error("Unable to initialize security protection.");
        }

        setCsrfToken(data.csrfToken);
      } catch (error) {
        setMessage(error.message || "Unable to connect to the server.");
      }
    }

    initialize();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");

    if (!token) {
      setMessage("The reset link is missing its security token.");
      return;
    }

    if (password.length < 8 || password.length > 72) {
      setMessage("Password must contain between 8 and 72 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setMessage("The passwords do not match.");
      return;
    }

    if (!csrfToken) {
      setMessage("Security initialization is incomplete. Refresh and try again.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/v1/auth/reset-password", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({
          token,
          new_password: password,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Password reset failed.");
      }

      setSuccess(true);
      setMessage("Your password has been changed successfully.");
      setPassword("");
      setConfirmPassword("");
    } catch (error) {
      setMessage(error.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        background: "#fffaf8",
        fontFamily: "'DM Sans', sans-serif",
        color: "#422b36",
      }}
    >
      <section
        style={{
          width: "100%",
          maxWidth: "460px",
          padding: "42px",
          border: "1px solid #efdee3",
          borderRadius: "20px",
          background: "#ffffff",
          boxShadow: "0 18px 55px rgba(99, 55, 76, 0.08)",
        }}
      >
        <a
          href="/"
          style={{
            color: "#9f4564",
            textDecoration: "none",
            fontWeight: 700,
            fontSize: "24px",
          }}
        >
          securestore<span style={{ color: "#c96b88" }}>.</span>
        </a>

        <p
          style={{
            marginTop: "32px",
            color: "#9f4564",
            letterSpacing: "2px",
            fontSize: "11px",
            fontWeight: 700,
          }}
        >
          ACCOUNT SECURITY
        </p>

        <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: "34px" }}>
          Reset your password.
        </h1>

        {!token ? (
          <p role="alert">
            The reset link is invalid or missing its token. Please request a
            new password reset email.
          </p>
        ) : success ? (
          <>
            <p role="status" style={{ color: "#39734b" }}>{message}</p>
            <a
              href="/"
              style={{
                display: "inline-block",
                marginTop: "18px",
                padding: "14px 22px",
                borderRadius: "9px",
                background: "#9f4564",
                color: "white",
                textDecoration: "none",
              }}
            >
              Return to store →
            </a>
          </>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "grid", gap: "18px" }}>
            <p style={{ color: "#8b6877", lineHeight: 1.6 }}>
              Choose a new password for your Secure University e-Store account.
            </p>

            <label style={{ display: "grid", gap: "8px" }}>
              New password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                required
                style={inputStyle}
              />
            </label>

            <label style={{ display: "grid", gap: "8px" }}>
              Confirm new password
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                required
                style={inputStyle}
              />
            </label>

            {message && (
              <p role="alert" style={{ color: "#a13f54", lineHeight: 1.5 }}>
                {message}
              </p>
            )}

            <button
              type="submit"
              disabled={loading || !csrfToken}
              style={{
                border: 0,
                borderRadius: "9px",
                padding: "15px",
                background: "#9f4564",
                color: "#fff",
                fontWeight: 700,
                cursor: "pointer",
                opacity: loading || !csrfToken ? 0.65 : 1,
              }}
            >
              {loading ? "Updating password..." : "Update password →"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "13px",
  border: "1px solid #efdee3",
  borderRadius: "9px",
  background: "#fffaf8",
  color: "#422b36",
  fontSize: "15px",
};

export default ResetPassword;
