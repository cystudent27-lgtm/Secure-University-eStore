
const session = require("express-session");
const MySQLStore = require("express-mysql-session")(session);

const pool = require("./database");

const sessionStore = new MySQLStore(
    {
        clearExpired: true,
        checkExpirationInterval: 15 * 60 * 1000,
        expiration: 1000 * 60 * 60,
        createDatabaseTable: true,
        schema: {
            tableName: "SESSIONS",
            columnNames: {
                session_id: "session_id",
                expires: "expires",
                data: "data"
            }
        }
    },
    pool
);

const sessionMiddleware = session({
    name: "estore.sid",
    secret: process.env.SESSION_SECRET,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: "auto",
        sameSite: "lax",
        maxAge: 60 * 60 * 1000
    }
});

module.exports = sessionMiddleware;
module.exports.store = sessionStore;
