
-- =====================================================
-- Secure University e-Store
-- Database Schema - Based on Official M1 ERD
-- MySQL 8.x
-- =====================================================

CREATE DATABASE IF NOT EXISTS estore_db
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE estore_db;

-- =====================================================
-- 1. USERS
-- =====================================================

CREATE TABLE IF NOT EXISTS USERS (
    user_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(30) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    mfa_secret_encrypted VARCHAR(255) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT chk_users_role
        CHECK (role IN (
            'CUSTOMER',
            'VENDOR',
            'STORE_ADMIN',
            'SECURITY_AUDITOR'
        ))
) ENGINE=InnoDB;

-- =====================================================
-- 2. VENDORS
-- =====================================================

CREATE TABLE IF NOT EXISTS VENDORS (
    vendor_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL UNIQUE,
    store_name VARCHAR(150) NOT NULL,
    store_description TEXT NULL,
    approval_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    approved_by BIGINT NULL,
    approved_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_vendors_user
        FOREIGN KEY (user_id)
        REFERENCES USERS(user_id),

    CONSTRAINT fk_vendors_approved_by
        FOREIGN KEY (approved_by)
        REFERENCES USERS(user_id),

    CONSTRAINT chk_vendors_approval_status
        CHECK (approval_status IN (
            'PENDING',
            'APPROVED',
            'REJECTED',
            'SUSPENDED'
        ))
) ENGINE=InnoDB;

-- =====================================================
-- 3. CATEGORIES
-- =====================================================

CREATE TABLE IF NOT EXISTS CATEGORIES (
    category_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- =====================================================
-- 4. PRODUCTS
-- =====================================================

CREATE TABLE IF NOT EXISTS PRODUCTS (
    product_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    vendor_id BIGINT NOT NULL,
    product_name VARCHAR(200) NOT NULL,
    description TEXT NULL,
    price DECIMAL(10,2) NOT NULL,
    stock_quantity INT NOT NULL,
    category_id BIGINT NOT NULL,
    image_url VARCHAR(2048) NULL,
    product_status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_products_vendor
        FOREIGN KEY (vendor_id)
        REFERENCES VENDORS(vendor_id),

    CONSTRAINT fk_products_category
        FOREIGN KEY (category_id)
        REFERENCES CATEGORIES(category_id),

    CONSTRAINT chk_products_price
        CHECK (price > 0),

    CONSTRAINT chk_products_stock
        CHECK (stock_quantity >= 0),

    CONSTRAINT chk_products_status
        CHECK (product_status IN (
            'DRAFT',
            'PUBLISHED',
            'UNPUBLISHED',
            'SUSPENDED'
        ))
) ENGINE=InnoDB;

-- =====================================================
-- 5. CARTS
-- =====================================================

CREATE TABLE IF NOT EXISTS CARTS (
    cart_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id BIGINT NOT NULL UNIQUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_carts_customer
        FOREIGN KEY (customer_id)
        REFERENCES USERS(user_id)
) ENGINE=InnoDB;

-- =====================================================
-- 6. CART_ITEMS
-- =====================================================

CREATE TABLE IF NOT EXISTS CART_ITEMS (
    cart_item_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    cart_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    quantity INT NOT NULL,
    added_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_cart_items_cart
        FOREIGN KEY (cart_id)
        REFERENCES CARTS(cart_id),

    CONSTRAINT fk_cart_items_product
        FOREIGN KEY (product_id)
        REFERENCES PRODUCTS(product_id),

    CONSTRAINT uq_cart_product
        UNIQUE (cart_id, product_id),

    CONSTRAINT chk_cart_items_quantity
        CHECK (quantity > 0)
) ENGINE=InnoDB;

-- =====================================================
-- 7. COUPONS
-- =====================================================

CREATE TABLE IF NOT EXISTS COUPONS (
    coupon_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    coupon_code VARCHAR(50) NOT NULL UNIQUE,
    discount_type VARCHAR(20) NOT NULL,
    discount_value DECIMAL(10,2) NOT NULL,
    max_uses INT NOT NULL,
    used_count INT NOT NULL DEFAULT 0,
    start_at TIMESTAMP NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_coupons_discount_type
        CHECK (discount_type IN (
            'PERCENTAGE',
            'FIXED_AMOUNT'
        )),

    CONSTRAINT chk_coupons_discount_value
        CHECK (discount_value > 0),

    CONSTRAINT chk_coupons_max_uses
        CHECK (max_uses > 0),

    CONSTRAINT chk_coupons_used_count
        CHECK (
            used_count >= 0
            AND used_count <= max_uses
        ),

    CONSTRAINT chk_coupons_percentage
        CHECK (
            discount_type <> 'PERCENTAGE'
            OR discount_value <= 100
        ),

    CONSTRAINT chk_coupons_dates
        CHECK (expires_at > start_at)
) ENGINE=InnoDB;

-- =====================================================
-- 8. ORDERS
-- =====================================================

CREATE TABLE IF NOT EXISTS ORDERS (
    order_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id BIGINT NOT NULL,
    coupon_id BIGINT NULL,
    order_status VARCHAR(30) NOT NULL DEFAULT 'CREATED',
    subtotal DECIMAL(10,2) NOT NULL,
    discount_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
    total_amount DECIMAL(10,2) NOT NULL,
    shipping_address_snapshot JSON NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_orders_customer
        FOREIGN KEY (customer_id)
        REFERENCES USERS(user_id),

    CONSTRAINT fk_orders_coupon
        FOREIGN KEY (coupon_id)
        REFERENCES COUPONS(coupon_id),

    CONSTRAINT chk_orders_status
        CHECK (order_status IN (
            'CREATED',
            'PENDING_PAYMENT',
            'PAID',
            'SHIPPED',
            'DELIVERED',
            'CANCELLED',
            'REFUNDED'
        )),

    CONSTRAINT chk_orders_amounts
        CHECK (
            subtotal >= 0
            AND discount_amount >= 0
            AND total_amount >= 0
            AND discount_amount <= subtotal
            AND total_amount = subtotal - discount_amount
        )
) ENGINE=InnoDB;

-- =====================================================
-- 9. ORDER_ITEMS
-- =====================================================

CREATE TABLE IF NOT EXISTS ORDER_ITEMS (
    order_item_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,
    line_total DECIMAL(10,2) NOT NULL,

    CONSTRAINT fk_order_items_order
        FOREIGN KEY (order_id)
        REFERENCES ORDERS(order_id),

    CONSTRAINT fk_order_items_product
        FOREIGN KEY (product_id)
        REFERENCES PRODUCTS(product_id),

    CONSTRAINT uq_order_item_product
        UNIQUE (order_item_id, product_id),

    CONSTRAINT chk_order_items_quantity
        CHECK (quantity > 0),

    CONSTRAINT chk_order_items_unit_price
        CHECK (unit_price > 0),

    CONSTRAINT chk_order_items_line_total
        CHECK (
            line_total >= 0
            AND line_total = quantity * unit_price
        )
) ENGINE=InnoDB;

-- =====================================================
-- 10. PAYMENTS
-- =====================================================

CREATE TABLE IF NOT EXISTS PAYMENTS (
    payment_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id BIGINT NOT NULL,
    payment_reference VARCHAR(100) NOT NULL UNIQUE,
    webhook_event_id VARCHAR(100) NULL UNIQUE,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    amount DECIMAL(10,2) NOT NULL,
    currency CHAR(3) NOT NULL,
    provider VARCHAR(50) NOT NULL,
    paid_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_payments_order
        FOREIGN KEY (order_id)
        REFERENCES ORDERS(order_id),

    CONSTRAINT chk_payments_status
        CHECK (payment_status IN (
            'PENDING',
            'VERIFIED',
            'FAILED',
            'REFUNDED'
        )),

    CONSTRAINT chk_payments_amount
        CHECK (amount > 0)
) ENGINE=InnoDB;

-- =====================================================
-- 11. REVIEWS
-- =====================================================

CREATE TABLE IF NOT EXISTS REVIEWS (
    review_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    order_item_id BIGINT NOT NULL,
    rating INT NOT NULL,
    review_text TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_reviews_customer
        FOREIGN KEY (customer_id)
        REFERENCES USERS(user_id),

    CONSTRAINT fk_reviews_product
        FOREIGN KEY (product_id)
        REFERENCES PRODUCTS(product_id),

    CONSTRAINT fk_reviews_order_item
        FOREIGN KEY (order_item_id, product_id)
        REFERENCES ORDER_ITEMS(order_item_id, product_id),

    CONSTRAINT uq_reviews_order_item
        UNIQUE (order_item_id),

    CONSTRAINT chk_reviews_rating
        CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB;

-- =====================================================
-- 12. AUDIT_LOG
-- =====================================================

CREATE TABLE IF NOT EXISTS AUDIT_LOG (
    audit_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    admin_id BIGINT NOT NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id BIGINT NULL,
    reason TEXT NULL,
    ip_address VARCHAR(45) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_audit_log_admin
        FOREIGN KEY (admin_id)
        REFERENCES USERS(user_id)
) ENGINE=InnoDB;

-- =====================================================
-- 13. SECURITY_EVENTS
-- =====================================================

CREATE TABLE IF NOT EXISTS SECURITY_EVENTS (
    event_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NULL,
    event_type VARCHAR(100) NOT NULL,
    severity VARCHAR(20) NOT NULL,
    source_ip VARCHAR(45) NULL,
    description TEXT NULL,
    endpoint VARCHAR(255) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_security_events_user
        FOREIGN KEY (user_id)
        REFERENCES USERS(user_id),

    CONSTRAINT chk_security_events_severity
        CHECK (severity IN (
            'LOW',
            'MEDIUM',
            'HIGH',
            'CRITICAL'
        ))
) ENGINE=InnoDB;
