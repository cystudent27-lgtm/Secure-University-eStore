
require("dotenv").config();

const readline = require("readline");
const bcrypt = require("bcrypt");
const pool = require("../config/database");

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function ask(question) {
    return new Promise((resolve) => {
        rl.question(question, resolve);
    });
}

function askHidden(question) {
    return new Promise((resolve, reject) => {
        const stdin = process.stdin;

        if (!stdin.isTTY) {
            return reject(new Error("Interactive terminal required"));
        }

        let password = "";

        process.stdout.write(question);
        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding("utf8");

        function cleanup() {
            stdin.setRawMode(false);
            stdin.pause();
            stdin.removeListener("data", onData);
        }

        function onData(key) {
            if (key === "\u0003") {
                cleanup();
                process.stdout.write("\n");
                reject(new Error("Operation cancelled"));
                return;
            }

            if (key === "\r" || key === "\n") {
                cleanup();
                process.stdout.write("\n");
                resolve(password);
                return;
            }

            if (key === "\u007f" || key === "\b") {
                password = password.slice(0, -1);
                return;
            }

            if (key >= " " && key !== "\u007f") {
                password += key;
            }
        }

        stdin.on("data", onData);
    });
}

async function createAdmin() {
    let connection;
    let lockAcquired = false;

    try {
        console.log("\n=== Create First Store Administrator ===\n");

        const fullName = (await ask("Full name: ")).trim();
        const email = (await ask("Email: ")).trim().toLowerCase();
        const password = await askHidden("Password (hidden): ");

        if (fullName.length < 2 || fullName.length > 150) {
            throw new Error("Name must be between 2 and 150 characters");
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            throw new Error("Please enter a valid email address");
        }

        if (password.length < 12 || password.length > 72) {
            throw new Error("Password must be between 12 and 72 characters");
        }

        connection = await pool.getConnection();

        const [locks] = await connection.execute(
            "SELECT GET_LOCK('estore_bootstrap_admin', 10) AS acquired"
        );

        if (locks[0].acquired !== 1) {
            throw new Error("Could not acquire administrator creation lock");
        }

        lockAcquired = true;

        const [admins] = await connection.execute(
            "SELECT user_id FROM USERS WHERE role = 'STORE_ADMIN' LIMIT 1"
        );

        if (admins.length > 0) {
            throw new Error("A STORE_ADMIN account already exists");
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const [result] = await connection.execute(
            `INSERT INTO USERS
                (full_name, email, password_hash, role)
             VALUES (?, ?, ?, 'STORE_ADMIN')`,
            [fullName, email, passwordHash]
        );

        console.log("\nAdministrator created successfully.");
        console.log("User ID:", result.insertId);
        console.log("Role: STORE_ADMIN");
        console.log("Email:", email);

    } finally {
        if (lockAcquired && connection) {
            await connection.execute(
                "SELECT RELEASE_LOCK('estore_bootstrap_admin')"
            );
        }

        if (connection) {
            connection.release();
        }

        rl.close();
        await pool.end();
    }
}

createAdmin().catch((error) => {
    console.error("\nAdministrator creation failed:", error.message);
    process.exitCode = 1;
});
