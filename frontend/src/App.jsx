
import { useEffect, useMemo, useState } from "react";
import { AdminDashboard, AuditorDashboard } from "./RoleDashboards.jsx";
import "./App.css";

function App() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState("All Products");
  const [search, setSearch] = useState("");
  const [cartCount, setCartCount] = useState(0);
  const [cartItems, setCartItems] = useState([]);
  const [cartSubtotal, setCartSubtotal] = useState(0);
  const [showCart, setShowCart] = useState(false);
  const [cartActionLoading, setCartActionLoading] = useState(false);
  const [cartBusyProductId, setCartBusyProductId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [user, setUser] = useState(null);
  const [csrfToken, setCsrfToken] = useState("");
  const [orders, setOrders] = useState([]);
  const [showLogin, setShowLogin] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [showVendorForm, setShowVendorForm] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [vendorProducts, setVendorProducts] = useState([]);
  const [vendorMessage, setVendorMessage] = useState([]);

  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaSetupRequired, setMfaSetupRequired] = useState(false);
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaCode, setMfaCode] = useState("");

  const [showCheckout, setShowCheckout] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState("");

  async function refreshStoreData() {
    const [productsResponse, categoriesResponse] = await Promise.all([
      fetch("/api/v1/products"),
      fetch("/api/v1/categories"),
    ]);

    if (!productsResponse.ok || !categoriesResponse.ok) {
      throw new Error("Unable to load store data.");
    }

    const productsData = await productsResponse.json();
    const categoriesData = await categoriesResponse.json();

    if (!productsData.success || !categoriesData.success) {
      throw new Error("The server could not return store data.");
    }

    setProducts(productsData.products || []);
    setCategories(categoriesData.categories || []);
  }

  async function refreshCsrfToken() {
    const response = await fetch("/api/v1/csrf-token", {
      credentials: "include",
    });

    const data = await response.json();

    if (!response.ok || !data.csrfToken) {
      throw new Error("Unable to initialize security token.");
    }

    setCsrfToken(data.csrfToken);
    return data.csrfToken;
  }

  async function refreshCart() {
    const response = await fetch("/api/v1/cart", {
      credentials: "include",
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.message || "Unable to load your cart.");
    }

    const cart = data.cart || {};

    setCartItems(Array.isArray(cart.items) ? cart.items : []);
    setCartCount(Number(cart.total_items || 0));
    setCartSubtotal(Number(cart.subtotal || 0));
  }

  async function handleCheckout(event) {
    event.preventDefault();

    if (checkoutLoading || cartItems.length === 0) return;

    setCheckoutLoading(true);
    setCheckoutMessage("");

    try {
      const form = new FormData(event.currentTarget);
      const token = csrfToken || await refreshCsrfToken();

      const response = await fetch("/api/v1/orders", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({
          shipping_address: {
            recipient_name: String(form.get("recipient_name") || "").trim(),
            phone: String(form.get("phone") || "").trim(),
            address_line: String(form.get("address_line") || "").trim(),
            city: String(form.get("city") || "").trim(),
            country: String(form.get("country") || "").trim(),
          },
          coupon_code:
            String(form.get("coupon_code") || "").trim() || undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success || !data.checkout_url) {
        throw new Error(data.message || "Unable to create your order.");
      }

      const checkoutUrl = new URL(
        data.checkout_url,
        window.location.origin
      );

      const reference = checkoutUrl.searchParams.get("reference");

      if (!reference) {
        throw new Error("Payment reference was not returned.");
      }

      window.location.assign(
        `/paylab/checkout?reference=${encodeURIComponent(reference)}`
      );
    } catch (err) {
      setCheckoutMessage(
        err.message || "Checkout failed. Please try again."
      );
    } finally {
      setCheckoutLoading(false);
    }
  }

  async function handleAddToCart(product) {
    if (!user) {
      setAuthMessage("Please sign in to add products to your bag.");
      setShowLogin(true);
      return;
    }

    if (user.role !== "CUSTOMER") {
      setAuthMessage("Only customer accounts can add products to the bag.");
      return;
    }

    setCartBusyProductId(product.product_id);
    setAuthMessage("");

    try {
      const token = await refreshCsrfToken();

      const response = await fetch("/api/v1/cart/items", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({
          product_id: product.product_id,
          quantity: 1,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to add this product to your bag.");
      }

      await refreshCart();
      setAuthMessage(`${product.product_name} was added to your bag.`);
    } catch (err) {
      setAuthMessage(err.message || "Something went wrong. Please try again.");
    } finally {
      setCartBusyProductId(null);
    }
  }

  async function handleCartQuantityChange(productId, quantity) {
    if (quantity < 1) {
      await handleRemoveCartItem(productId);
      return;
    }

    setCartActionLoading(true);
    setAuthMessage("");

    try {
      const token = await refreshCsrfToken();

      const response = await fetch(`/api/v1/cart/items/${productId}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({ quantity }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to update this item.");
      }

      await refreshCart();
    } catch (err) {
      setAuthMessage(err.message || "Unable to update this item.");
    } finally {
      setCartActionLoading(false);
    }
  }

  async function handleRemoveCartItem(productId) {
    setCartActionLoading(true);
    setAuthMessage("");

    try {
      const token = await refreshCsrfToken();

      const response = await fetch(`/api/v1/cart/items/${productId}`, {
        method: "DELETE",
        credentials: "include",
        headers: {
          "X-CSRF-Token": token,
        },
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to remove this item.");
      }

      await refreshCart();

      if (cartItems.length <= 1) {
        setShowCheckout(false);
        setCheckoutMessage("");
      }

      setAuthMessage("Item removed from your bag.");
    } catch (err) {
      setAuthMessage(err.message || "Unable to remove this item.");
    } finally {
      setCartActionLoading(false);
    }
  }

  async function loadVendorProducts() {
    const response = await fetch("/api/v1/products/mine", {
      credentials: "include",
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.message || "Unable to load your products.");
    }

    setVendorProducts(data.products || []);
  }

  useEffect(() => {
    let cancelled = false;

    async function initializeStore() {
      try {
        setLoading(true);
        setError("");

        const [productsResponse, categoriesResponse] = await Promise.all([
          fetch("/api/v1/products"),
          fetch("/api/v1/categories"),
        ]);

        if (!productsResponse.ok || !categoriesResponse.ok) {
          throw new Error("Unable to load store data.");
        }

        const productsData = await productsResponse.json();
        const categoriesData = await categoriesResponse.json();

        if (!productsData.success || !categoriesData.success) {
          throw new Error("The server could not return store data.");
        }

        if (cancelled) return;

        setProducts(productsData.products || []);
        setCategories(categoriesData.categories || []);

        const csrfResponse = await fetch("/api/v1/csrf-token", {
          credentials: "include",
        });

        const csrfData = await csrfResponse.json();

        if (!cancelled && csrfResponse.ok) {
          setCsrfToken(csrfData.csrfToken || "");
        }

        const meResponse = await fetch("/api/v1/auth/me", {
          credentials: "include",
        });

        if (meResponse.ok) {
          const meData = await meResponse.json();

          if (!cancelled && meData.success) {
            setUser(meData.user);

            if (meData.user.role === "VENDOR") {
              const vendorResponse = await fetch(
                "/api/v1/products/mine",
                { credentials: "include" }
              );

              const vendorData = await vendorResponse.json();

              if (!cancelled && vendorResponse.ok && vendorData.success) {
                setVendorProducts(vendorData.products || []);
              }
            }

            if (meData.user.role === "CUSTOMER") {
              try {
                const cartResponse = await fetch("/api/v1/cart", {
                  credentials: "include",
                });

                const cartData = await cartResponse.json();

                if (!cancelled && cartResponse.ok && cartData.success) {
                  const cart = cartData.cart || {};

                  setCartItems(Array.isArray(cart.items) ? cart.items : []);
                  setCartCount(Number(cart.total_items || 0));
                  setCartSubtotal(Number(cart.subtotal || 0));
                }
              } catch {
                if (!cancelled) {
                  setCartItems([]);
                  setCartCount(0);
                  setCartSubtotal(0);
                }
              }
            }
          }
        }
      } catch {
        if (!cancelled) {
          setError("We couldn't connect to the store. Please try again.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    initializeStore();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (user?.role !== "CUSTOMER") {
      setOrders([]);
      return;
    }

    const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${scheme}//${window.location.host}/ws/orders`);

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);

        if (message.type === "orders" && Array.isArray(message.orders)) {
          setOrders(message.orders);
        }

        if (message.type === "order_status") {
          setOrders((current) =>
            current.map((order) =>
              Number(order.order_id) === Number(message.order_id)
                ? { ...order, order_status: message.order_status }
                : order
            )
          );
        }
      } catch {
        /* Ignore invalid socket messages. */
      }
    };

    return () => ws.close();
  }, [user]);

  async function handleLogin(event) {
    event.preventDefault();
    setAuthLoading(true);
    setAuthMessage("");

    try {
      const form = new FormData(event.currentTarget);
      const token = csrfToken || await refreshCsrfToken();

      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({
          email: form.get("email"),
          password: form.get("password"),
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Login failed.");
      }

      if (data.requiresMfa) {
        setMfaRequired(true);
        setMfaSetupRequired(Boolean(data.setupRequired));
        setMfaCode("");
        setMfaSecret("");

        if (data.setupRequired) {
          const mfaToken = await refreshCsrfToken();

          const setupResponse = await fetch("/api/v1/auth/mfa/setup", {
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              "X-CSRF-Token": mfaToken,
            },
            body: JSON.stringify({}),
          });

          const setupData = await setupResponse.json();

          if (!setupResponse.ok || !setupData.success) {
            throw new Error(
              setupData.message || "Unable to start MFA setup."
            );
          }

          setMfaSecret(setupData.secret);
          setAuthMessage(
            "MFA setup required. Add this secret to your authenticator app."
          );
        } else {
          setAuthMessage(
            "Enter the six-digit code from your authenticator app."
          );
        }

        await refreshCsrfToken();
        return;
      }

      setUser(data.user);
      setShowLogin(false);
      setAuthMessage(`Welcome, ${data.user.full_name}!`);

      await refreshCsrfToken();

      if (data.user.role === "VENDOR") {
        await loadVendorProducts();
      }

      if (data.user.role === "CUSTOMER") {
        try {
          await refreshCart();
        } catch {
          setCartCount(0);
        }
      }
    } catch (err) {
      setAuthMessage(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleMfaVerify(event) {
    event.preventDefault();

    if (mfaCode.length !== 6) {
      setAuthMessage("Enter a valid six-digit authenticator code.");
      return;
    }

    setAuthLoading(true);
    setAuthMessage("");

    try {
      const token = await refreshCsrfToken();

      const response = await fetch("/api/v1/auth/mfa/verify", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({
          code: mfaCode,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "MFA verification failed.");
      }

      setUser(data.user);
      setMfaRequired(false);
      setMfaSetupRequired(false);
      setMfaSecret("");
      setMfaCode("");
      setShowLogin(false);
      setAuthMessage(`Welcome, ${data.user.full_name}!`);

      await refreshCsrfToken();

      if (data.user.role === "VENDOR") {
        await loadVendorProducts();
      }
    } catch (err) {
      setAuthMessage(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleForgotPassword(event) {
    event.preventDefault();
    setAuthLoading(true);
    setAuthMessage("");

    try {
      const form = new FormData(event.currentTarget);
      const token = csrfToken || await refreshCsrfToken();

      const response = await fetch("/api/v1/auth/forgot-password", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({
          email: form.get("email"),
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to send reset email."
        );
      }

      setAuthMessage(
        data.message ||
        "If an active account exists, password reset instructions have been sent."
      );

      setShowForgotPassword(false);
    } catch (err) {
      setAuthMessage(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    setAuthLoading(true);
    setAuthMessage("");

    try {
      const token = csrfToken || await refreshCsrfToken();

      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({}),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to log out.");
      }

      setUser(null);
      setCartItems([]);
      setCartCount(0);
      setCartSubtotal(0);
      setShowCart(false);
      setShowCheckout(false);
      setCheckoutMessage("");
      setVendorProducts([]);
      setShowVendorForm(false);
      setMfaRequired(false);
      setMfaSetupRequired(false);
      setMfaSecret("");
      setMfaCode("");
      setAuthMessage("You have signed out successfully.");

      await refreshCsrfToken();
    } catch (err) {
      setAuthMessage(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleVendorApplication(event) {
    event.preventDefault();
    setAuthLoading(true);
    setAuthMessage("");

    try {
      const form = new FormData(event.currentTarget);
      const token = csrfToken || await refreshCsrfToken();

      const response = await fetch("/api/v1/vendors/apply", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({
          storeName: form.get("storeName"),
          storeDescription: form.get("storeDescription"),
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to submit application.");
      }

      setShowVendorForm(false);
      setAuthMessage(
        "Your store application has been submitted and is awaiting approval."
      );
    } catch (err) {
      setAuthMessage(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleProductCreate(event) {
    event.preventDefault();

    const formElement = event.currentTarget;

    setAuthLoading(true);
    setVendorMessage("");

    try {
      const formData = new FormData(formElement);
      const token = csrfToken || await refreshCsrfToken();

      const response = await fetch("/api/v1/products", {
        method: "POST",
        credentials: "include",
        headers: {
          "X-CSRF-Token": token,
        },
        body: formData,
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to create product.");
      }

      formElement.reset();

      setVendorMessage(
        "Product created successfully. It is now awaiting administrator approval."
      );

      await loadVendorProducts();
      await refreshStoreData();
    } catch (err) {
      setVendorMessage(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const matchesCategory =
        selectedCategory === "All Products" ||
        product.category_name === selectedCategory;

      const searchText = search.trim().toLowerCase();

      const matchesSearch =
        (product.product_name || "").toLowerCase().includes(searchText) ||
        (product.description || "").toLowerCase().includes(searchText);

      return matchesCategory && matchesSearch;
    });
  }, [products, selectedCategory, search]);

  const formatPrice = (price) => {
    const amount = Number(price);

    return Number.isFinite(amount)
      ? `JOD ${amount.toFixed(2)}`
      : "Price unavailable";
  };

  const getProductNumber = (index) =>
    String(index + 1).padStart(2, "0");

  const categoryOptions = [
    "All Products",
    ...categories.map((category) => category.category_name),
  ];

  return (
    <div className="store">
      <div className="announcement">
        <span>THE CAMPUS EDITION</span>
        <span className="announcement-divider">✳</span>
        Thoughtfully picked for your university life
        <span className="announcement-divider">✳</span>
        <span>SHOP WITH CONFIDENCE</span>
      </div>

      <header className="navbar">
        <a className="brand" href="#home">
          <span className="brand-icon">s.</span>
          <span className="brand-name">
            <strong>secure<span>store</span></strong>
            <small>THE UNIVERSITY MARKETPLACE</small>
          </span>
        </a>

        <nav className="nav-links">
          <a className="active" href="#home">Home</a>
          <a href="#products">The Edit</a>
          <a href="#categories">Collections</a>
          <a href="#about">Our Story</a>
        </nav>

        <div className="nav-actions">
          {user ? (
            <>
              <span className="signed-user">
                {user.full_name}
                <small>{user.role}</small>
              </span>

              <button
                className="login-button"
                type="button"
                onClick={handleLogout}
                disabled={authLoading}
              >
                Sign out →
              </button>
            </>
          ) : (
            <button
              className="login-button"
              type="button"
              onClick={() => {
                setAuthMessage("");
                setShowLogin((value) => !value);
              }}
            >
              Sign in →
            </button>
          )}

          <button
            className="cart-button"
            type="button"
            onClick={async () => {
              if (!user) {
                setAuthMessage("Please sign in to view your bag.");
                setShowLogin(true);
                return;
              }

              if (user.role !== "CUSTOMER") {
                setAuthMessage("The shopping bag is available to customer accounts.");
                return;
              }

              setShowLogin(false);
              setShowVendorForm(false);
              setAuthMessage("");

              const nextState = !showCart;
              setShowCart(nextState);

              if (nextState) {
                try {
                  await refreshCart();
                } catch (err) {
                  setAuthMessage(err.message || "Unable to load your bag.");
                }
              }
            }}
          >
            Bag <span className="cart-count">{cartCount}</span>
          </button>
        </div>
      </header>

      {(showLogin || showVendorForm || authMessage) && (
        <section className="account-panel">
          {showLogin && !user && !showForgotPassword && !mfaRequired && (
            <form className="account-form" onSubmit={handleLogin}>
              <div className="panel-heading">
                <span className="section-kicker">WELCOME BACK</span>
                <h2>Sign in to your account.</h2>
              </div>

              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                />
              </label>

              <label>
                Password
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
              </label>

              <button
                className="primary-button"
                type="submit"
                disabled={authLoading}
              >
                {authLoading ? "Signing in..." : "Sign in →"}
              </button>
              <button type="button" className="panel-close" onClick={() => { setAuthMessage(""); setShowForgotPassword(true); }}>Forgot Password?</button>


              <button
                type="button"
                className="panel-close"
                onClick={() => setShowLogin(false)}
              >
                Close
              </button>
            </form>
          )}

          {mfaRequired && !user && (
            <form className="account-form" onSubmit={handleMfaVerify}>
              <div className="panel-heading">
                <span className="section-kicker">
                  TWO-FACTOR AUTHENTICATION
                </span>
                <h2>
                  {mfaSetupRequired
                    ? "Set up your authenticator."
                    : "Verify your identity."}
                </h2>
              </div>

              {mfaSetupRequired && (
                <>
                  <p>
                    Open Google Authenticator or another compatible
                    authenticator app. Add a new account using this setup key.
                  </p>

                  <label>
                    Authenticator setup key
                    <input
                      type="text"
                      value={mfaSecret}
                      readOnly
                      autoComplete="off"
                    />
                  </label>

                  <button
                    type="button"
                    className="panel-close"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(mfaSecret);
                        setAuthMessage("Authenticator setup key copied.");
                      } catch {
                        setAuthMessage(
                          "Copy the setup key manually from the field."
                        );
                      }
                    }}
                  >
                    Copy setup key
                  </button>
                </>
              )}

              <p>
                {mfaSetupRequired
                  ? "After adding the key, enter the current six-digit code shown in your authenticator app."
                  : "Enter the current six-digit code from your authenticator app."}
              </p>

              <label>
                Six-digit authenticator code
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(event) =>
                    setMfaCode(
                      event.target.value.replace(/\D/g, "").slice(0, 6)
                    )
                  }
                  autoComplete="one-time-code"
                  required
                />
              </label>

              <button
                className="primary-button"
                type="submit"
                disabled={authLoading || mfaCode.length !== 6}
              >
                {authLoading ? "Verifying..." : "Verify and continue"}
              </button>

              <button
                type="button"
                className="panel-close"
                onClick={() => {
                  setShowLogin(false);
                  setMfaRequired(false);
                  setMfaSetupRequired(false);
                  setMfaSecret("");
                  setMfaCode("");
                  setAuthMessage("");
                }}
              >
                Cancel
              </button>
            </form>
          )}

          {showForgotPassword && !user && (
            <form className="account-form" onSubmit={handleForgotPassword}>
              <div className="panel-heading">
                <span className="section-kicker">ACCOUNT RECOVERY</span>
                <h2>Reset your password.</h2>
              </div>

              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                />
              </label>

              <button
                className="primary-button"
                type="submit"
                disabled={authLoading}
              >
                {authLoading ? "Sending..." : "Send reset instructions"}
              </button>

              <button
                type="button"
                className="panel-close"
                onClick={() => setShowForgotPassword(false)}
              >
                Back to sign in
              </button>
            </form>
          )}

          {user?.role === "CUSTOMER" && (
            <div className="account-form">
              <div className="panel-heading">
                <span className="section-kicker">SELL WITH US</span>
                <h2>Open your campus store.</h2>
              </div>

              <p>
                Apply to become a vendor. Your application will be reviewed
                before you can publish products.
              </p>

              {!showVendorForm ? (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => {
                    setAuthMessage("");
                    setShowVendorForm(true);
                  }}
                >
                  Apply to become a vendor →
                </button>
              ) : (
                <form onSubmit={handleVendorApplication}>
                  <label>
                    Store name
                    <input
                      name="storeName"
                      minLength="2"
                      maxLength="150"
                      required
                    />
                  </label>

                  <label>
                    Store description
                    <textarea
                      name="storeDescription"
                      maxLength="5000"
                      rows="4"
                    />
                  </label>

                  <button
                    className="primary-button"
                    type="submit"
                    disabled={authLoading}
                  >
                    {authLoading ? "Submitting..." : "Submit application →"}
                  </button>
                </form>
              )}
            </div>
          )}

          {authMessage && (
            <p className="form-message" role="status">{authMessage}</p>
          )}
        </section>
      )}

      {showCart && user?.role === "CUSTOMER" && (
        <section className="account-panel">
          <div
            className="account-form"
            style={{ width: "100%", maxWidth: "900px" }}
          >
            <div className="panel-heading">
              <span className="section-kicker">YOUR CAMPUS FINDS</span>
              <h2>Your shopping bag.</h2>
            </div>

            <div className="orders-status" style={{ margin: "18px 0", padding: "16px", border: "1px solid #efdee3", borderRadius: "12px" }}>
              <h3>My orders</h3>
              {orders.length === 0 ? <p>No orders to track yet.</p> : orders.map(order => (
                <div key={order.order_id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #efdee3" }}>
                  <strong>Order #{order.order_id}</strong>
                  <span>{order.order_status}</span>
                </div>
              ))}
            </div>

            {cartItems.length === 0 ? (
              <div className="empty-state cart-empty">
                <span>♥</span>
                <h3>Your bag is waiting.</h3>
                <p>Add something lovely from the campus edit.</p>
              </div>
            ) : (
              <div style={{ display: "grid", gap: "14px" }}>
                {cartItems.map((item) => (
                  <article
                    key={item.product_id}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(0, 1fr) auto auto",
                      alignItems: "center",
                      gap: "16px",
                      padding: "16px 0",
                      borderBottom: "1px solid #efdee3",
                    }}
                  >
                    <div>
                      <strong>{item.product_name}</strong>
                      <p style={{ margin: "6px 0 0", color: "#8b6877" }}>
                        {formatPrice(item.price)} each
                      </p>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
                      <button
                        type="button"
                        className="category-chip"
                        disabled={cartActionLoading}
                        aria-label={`Decrease quantity of ${item.product_name}`}
                        onClick={() =>
                          handleCartQuantityChange(
                            item.product_id,
                            Number(item.quantity) - 1
                          )
                        }
                      >
                        −
                      </button>

                      <strong>{item.quantity}</strong>

                      <button
                        type="button"
                        className="category-chip"
                        disabled={
                          cartActionLoading ||
                          Number(item.quantity) >= Number(item.stock_quantity)
                        }
                        aria-label={`Increase quantity of ${item.product_name}`}
                        onClick={() =>
                          handleCartQuantityChange(
                            item.product_id,
                            Number(item.quantity) + 1
                          )
                        }
                      >
                        +
                      </button>
                    </div>

                    <div style={{ textAlign: "right", minWidth: "110px" }}>
                      <strong>{formatPrice(item.line_total)}</strong>

                      <button
                        type="button"
                        className="panel-close"
                        disabled={cartActionLoading}
                        style={{
                          display: "block",
                          marginLeft: "auto",
                          marginTop: "7px",
                        }}
                        onClick={() => handleRemoveCartItem(item.product_id)}
                      >
                        Remove
                      </button>
                    </div>
                  </article>
                ))}

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingTop: "10px",
                    fontSize: "1.05rem",
                  }}
                >
                  <strong>Subtotal</strong>
                  <strong>{formatPrice(cartSubtotal)}</strong>
                </div>

                <div style={{ marginTop: "12px", display: "grid", gap: "14px" }}>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={checkoutLoading || cartItems.length === 0}
                    onClick={() => {
                      setShowCheckout((value) => !value);
                      setCheckoutMessage("");
                    }}
                  >
                    {showCheckout ? "Hide checkout" : "Continue to checkout →"}
                  </button>

                  {showCheckout && (
                    <form
                      onSubmit={handleCheckout}
                      style={{
                        display: "grid",
                        gap: "13px",
                        padding: "20px",
                        border: "1px solid #efdee3",
                        borderRadius: "14px",
                        background: "#fffaf8",
                      }}
                    >
                      <div>
                        <span className="section-kicker">ALMOST YOURS</span>
                        <h3 style={{ margin: "6px 0" }}>Shipping details</h3>
                        <p style={{ margin: 0, color: "#8b6877" }}>
                          Where should we send your campus finds?
                        </p>
                      </div>

                      <label>
                        Recipient name
                        <input
                          name="recipient_name"
                          type="text"
                          minLength={2}
                          maxLength={150}
                          autoComplete="name"
                          required
                        />
                      </label>

                      <label>
                        Phone number
                        <input
                          name="phone"
                          type="tel"
                          maxLength={30}
                          autoComplete="tel"
                          required
                        />
                      </label>

                      <label>
                        Address
                        <input
                          name="address_line"
                          type="text"
                          minLength={5}
                          maxLength={500}
                          autoComplete="street-address"
                          required
                        />
                      </label>

                      <label>
                        City
                        <input
                          name="city"
                          type="text"
                          maxLength={100}
                          autoComplete="address-level2"
                          required
                        />
                      </label>

                      <label>
                        Country
                        <input
                          name="country"
                          type="text"
                          defaultValue="Jordan"
                          maxLength={100}
                          autoComplete="country-name"
                          required
                        />
                      </label>

                      <label>
                        Coupon code (optional)
                        <input
                          name="coupon_code"
                          type="text"
                          maxLength={50}
                          autoComplete="off"
                        />
                      </label>

                      {checkoutMessage && (
                        <p className="form-message" role="alert">
                          {checkoutMessage}
                        </p>
                      )}

                      <button
                        type="submit"
                        className="primary-button"
                        disabled={checkoutLoading || cartItems.length === 0}
                      >
                        {checkoutLoading
                          ? "Creating your order..."
                          : "Proceed to PayLab →"}
                      </button>

                      <p style={{ margin: 0, fontSize: "0.85rem", color: "#8b6877" }}>
                        You will be redirected to the secure test payment page.
                      </p>
                    </form>
                  )}
                </div>
              </div>
            )}

            {authMessage && (
              <p className="form-message" role="status">{authMessage}</p>
            )}

            <button
              type="button"
              className="panel-close"
              style={{ marginTop: "18px" }}
              onClick={() => setShowCart(false)}
            >
              Close bag
            </button>
          </div>
        </section>
      )}

      {user?.role === "VENDOR" && (
        <section className="vendor-dashboard">
          <div className="section-heading">
            <div>
              <span className="section-kicker">YOUR SELLER SPACE</span>
              <h2>Your <em>store</em> dashboard.</h2>
              <p>Add products and keep track of their approval status.</p>
            </div>
          </div>

          <div className="vendor-create">
            <h3>Add a new product</h3>

            <form onSubmit={handleProductCreate}>
              <label>
                Product name
                <input
                  name="product_name"
                  minLength="2"
                  maxLength="150"
                  required
                />
              </label>

              <label>
                Description
                <textarea
                  name="description"
                  rows="3"
                  maxLength="5000"
                />
              </label>

              <div className="vendor-fields">
                <label>
                  Price (JOD)
                  <input
                    name="price"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                  />
                </label>

                <label>
                  Stock quantity
                  <input
                    name="stock_quantity"
                    type="number"
                    min="0"
                    step="1"
                    required
                  />
                </label>

                <label>
                  Category
                  <select name="category_id" required defaultValue="">
                    <option value="" disabled>Select category</option>
                    {categories.map((category) => (
                      <option
                        key={category.category_id}
                        value={category.category_id}
                      >
                        {category.category_name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label>
                Product image (JPEG, PNG, or WEBP — max 5 MB)
                <input
                  name="image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                />
              </label>

              <button
                className="primary-button"
                type="submit"
                disabled={authLoading}
              >
                {authLoading ? "Saving product..." : "Create product →"}
              </button>
            </form>

            {vendorMessage && (
              <p className="form-message" role="status">{vendorMessage}</p>
            )}
          </div>

          <div className="vendor-product-list">
            <h3>Your products</h3>

            {vendorProducts.length === 0 ? (
              <p>You haven't added any products yet.</p>
            ) : (
              <div className="vendor-product-grid">
                {vendorProducts.map((product) => (
                  <article
                    className="vendor-product-item"
                    key={product.product_id}
                  >
                    <strong>{product.product_name}</strong>
                    <span>{formatPrice(product.price)}</span>
                    <span className="product-status">
                      {product.product_status || "Status unavailable"}
                    </span>

                    {product.image_url && (
                      <img
                        src={product.image_url}
                        alt={product.product_name}
                      />
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {user?.role === "STORE_ADMIN" && <AdminDashboard />}
      {user?.role === "SECURITY_AUDITOR" && <AuditorDashboard />}

      {!["STORE_ADMIN", "SECURITY_AUDITOR"].includes(user?.role) && (
        <main>
          <section className="hero" id="home">
            <div className="hero-side-note">
              CURATED FOR CAMPUS LIFE · EST. 2026
            </div>

            <div className="hero-content">
              <div className="hero-kicker">
                <span className="kicker-line"></span>
                A BETTER WAY TO CAMPUS SHOP
              </div>

              <h1>
                Your days,<br />
                <em>beautifully</em><br />
                equipped<span className="hero-period">.</span>
              </h1>

              <p>
                From everyday essentials to little things that make a big
                difference. Find your next favorite, all in one place.
              </p>

              <div className="hero-actions">
                <a className="primary-button" href="#products">
                  Explore the edit <span>→</span>
                </a>

                <span className="hero-note">
                  A little something for every student.
                </span>
              </div>

              <div className="hero-index">
                <span>01 — 06</span>
                <span className="index-line"></span>
                <span>THE STUDENT COLLECTION</span>
              </div>
            </div>

            <div className="hero-art">
              <div className="art-orbit orbit-one"></div>
              <div className="art-orbit orbit-two"></div>

              <div className="art-stamp">
                <span>MADE FOR</span>
                <strong>YOUR<br />EVERYDAY</strong>
                <span>UNIVERSITY LIFE</span>
              </div>

              <div className="art-main-card">
                <span className="art-card-top">
                  THE CAMPUS EDIT · NO. 001
                </span>

                <div className="art-product">&#x2726;</div>

                <div className="art-card-bottom">
                  <span>GOOD FINDS.</span>
                  <strong>GOOD DAYS.</strong>
                </div>
              </div>

              <div className="art-mini-card mini-top">
                <span>✳</span>
                <small>THE LITTLE<br />THINGS MATTER</small>
              </div>

              <div className="art-mini-card mini-bottom">
                <span>♥</span>
                <small>YOUR NEW<br />FAVORITE PLACE</small>
              </div>

              <span className="art-vertical">
                DISCOVER · EXPLORE · ENJOY
              </span>
            </div>

            <div className="hero-bottom-note">
              <span>01 / A NEW CAMPUS SHOPPING EXPERIENCE</span>
              <span>SCROLL TO DISCOVER ↓</span>
            </div>
          </section>

          <section className="manifesto" id="about">
            <div className="manifesto-label">A NOTE FROM US</div>

            <div className="manifesto-content">
              <h2>University life is a collection of little moments.</h2>

              <p>
                The early mornings, the long study sessions, the plans with
                friends. We bring together the essentials that make all of
                it a little better.
              </p>
            </div>

            <div className="manifesto-mark">s.</div>
          </section>

          <section className="benefits">
            <div className="benefit-item">
              <span className="benefit-number">01</span>
              <div>
                <strong>Shop securely</strong>
                <small>Your safety is always a priority.</small>
              </div>
              <span className="benefit-symbol">→</span>
            </div>

            <div className="benefit-item">
              <span className="benefit-number">02</span>
              <div>
                <strong>Find your favorites</strong>
                <small>Useful picks for everyday life.</small>
              </div>
              <span className="benefit-symbol">✳</span>
            </div>

            <div className="benefit-item">
              <span className="benefit-number">03</span>
              <div>
                <strong>Made for campus</strong>
                <small>A marketplace with students in mind.</small>
              </div>
              <span className="benefit-symbol">♥</span>
            </div>
          </section>

          <section className="products-section" id="products">
            <div className="section-topline">
              <span>THE UNIVERSITY MARKETPLACE</span>
              <span>LIVE STORE COLLECTION</span>
            </div>

            <div className="section-heading">
              <div>
                <span className="section-kicker">A FEW GOOD FINDS</span>
                <h2>The <em>campus</em> edit<span>.</span></h2>
                <p>
                  Consider this your shortcut to the things you'll love using.
                </p>
              </div>

              <div className="section-side-note">
                <span>THOUGHTFULLY</span>
                <strong>SELECTED</strong>
                <span>FOR YOUR EVERYDAY</span>
              </div>
            </div>

            <div className="shop-controls" id="categories">
              <div className="category-list">
                {categoryOptions.map((category) => (
                  <button
                    key={category}
                    type="button"
                    className={
                      selectedCategory === category
                        ? "category-chip selected"
                        : "category-chip"
                    }
                    onClick={() => setSelectedCategory(category)}
                  >
                    {category}
                  </button>
                ))}
              </div>

              <label className="search-wrap">
                <span>⌕</span>
                <input
                  type="search"
                  placeholder="Find something lovely..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search products"
                />
              </label>
            </div>

            {loading && (
              <div className="empty-state">
                <span>✳</span>
                <h3>Finding lovely things...</h3>
                <p>Our collection is on its way.</p>
              </div>
            )}

            {!loading && error && (
              <div className="empty-state">
                <span>✳</span>
                <h3>Something went wrong.</h3>
                <p>{error}</p>

                <button
                  type="button"
                  className="add-button"
                  onClick={() => window.location.reload()}
                >
                  Try again →
                </button>
              </div>
            )}

            {!loading && !error && (
              <>
                <div className="product-grid">
                  {filteredProducts.map((product, index) => (
                    <article
                      className="product-card"
                      key={product.product_id}
                    >
                      <div
                        className={`product-image product-tone-${(index % 6) + 1}`}
                      >
                        <span className="product-number">
                          {getProductNumber(index)} / {String(products.length).padStart(2, "0")}
                        </span>

                        <span className="product-label">CAMPUS PICK</span>

                        {product.image_url ? (
                          <img
                            src={product.image_url}
                            alt={product.product_name}
                            className="product-photo"
                            loading="lazy"
                          />
                        ) : (
                          <span className="product-emoji">&#x1F6CD;&#xFE0F;</span>
                        )}

                        <span className="product-image-mark">&#x2665;</span>
                      </div>

                      <div className="product-info">
                        <div className="product-meta">
                          <span>{product.category_name}</span>
                          <span>{getProductNumber(index)}</span>
                        </div>

                        <h3>{product.product_name}</h3>

                        <p>
                          {product.description ||
                            "A thoughtful find for your everyday campus life."}
                        </p>

                        <div className="product-bottom">
                          <strong>{formatPrice(product.price)}</strong>

                          <button
                            type="button"
                            className="add-button"
                            onClick={() => handleAddToCart(product)}
                            disabled={
                              cartBusyProductId === product.product_id
                            }
                            aria-label={`Add ${product.product_name} to cart`}
                          >
                            {cartBusyProductId === product.product_id
                              ? "Adding..."
                              : <>Add to bag <span>+</span></>}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                {filteredProducts.length === 0 && (
                  <div className="empty-state">
                    <span>✳</span>
                    <h3>Nothing here just yet.</h3>
                    <p>
                      Try a different search or explore another collection.
                    </p>
                  </div>
                )}
              </>
            )}

            <div className="collection-footer">
              <span>END OF THE EDIT</span>
              <span>GOOD THINGS ARE ALWAYS WORTH DISCOVERING. →</span>
            </div>
          </section>

          <section className="closing-note">
            <span className="closing-star">&#x2726;</span>

            <p>
              A little more lovely.<br />
              <em>A little more you.</em>
            </p>

            <span className="closing-caption">
              SECURESTORE · YOUR CAMPUS MARKETPLACE
            </span>
          </section>
        </main>
      )}

      <footer className="footer">
        <a className="brand footer-brand" href="#home">
          <span className="brand-icon">s.</span>

          <span className="brand-name">
            <strong>secure<span>store</span></strong>
            <small>THE UNIVERSITY MARKETPLACE</small>
          </span>
        </a>

        <p>© 2026 Secure University e-Store. Made for campus life.</p>

        <a href="#home" className="back-top">BACK TO TOP ↑</a>
      </footer>
    </div>
  );
}

export default App;
