import "express-async-errors";

import { AdminLogin, AdminLogout, GetAllUsers, ValidateAdmin } from "./controllers/Admin";
import { CreateStock, DeleteStock, GetStocks } from "./controllers/Stocks";
import { GetDepositSetting, GetWithdrawSetting, UpdateDepositSetting, UpdateWithdrawSetting } from "./controllers/Setting";
import { GetProfile, SetLoginPin, UpdateProfile, VerifyLoginPin } from "./controllers/User";
import { IDepositSetting, IWithdrawSetting } from "./types/DBSchema/ISiteSettingSchema";
import { SendAuthOtp, VerifyAuthOtp } from "./controllers/Otp";
import { SendOtp, VerifyOtp } from "./controllers/Otp";
import { UserLogin, UserRegister } from "./controllers/Auth";

import { IAdminSchema } from "./types/DBSchema/IAdminSchema";
import { IDepositSchema } from "./types/DBSchema/IDepositSchema";
import { IUserSchema } from './types/DBSchema/IUserSchema';
import { InitialStep } from "./config/redis";
import { PORT } from "./config/constants";
import { RowDataPacket } from "mysql2";
import { Server } from "socket.io";
import { StatusCodes } from "http-status-codes";
import Uploader from "./routes/Uploader";
import { UserLogout } from "./controllers/Auth";
import adminAuthentication from "./middleware/admin-authentication";
import authRoutes from "./routes/auth";
import cors from "cors";
import { createServer } from "http";
import dotenv from "dotenv";
import express from "express";
import pool from "./config/dbconnect";
import socketAdminAuthentication from "./middleware/socket-admin-authentication";
import socketUserAuthentication from "./middleware/socket-user-authentication";
import storage from "./services/Unstorage";
import userAuthentication from "./middleware/user-authentication";
import z from "zod";

dotenv.config();

declare module 'express-serve-static-core' {
    interface Request {
        user?: IUserSchema;
        admin?: IAdminSchema;
    }
}

const app = express();

app.use(express.json());
const httpServer = createServer(app);

const io = new Server(httpServer, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"],
        allowedHeaders: ["access_token"],
        credentials: true,
    },
});
const adminio = io.of("/admin");
adminio.use(socketAdminAuthentication);
io.use(socketUserAuthentication);

// MIDDLEWARES
app.use(cors());
app.use(express.json())
app.use(express.urlencoded({ extended: true }));


//user routes

app.post("/login", UserLogin);
app.post("/register", UserRegister);
app.post("/send-otp", SendOtp)
app.post("/verify-otp", VerifyOtp)
app.post("/auth/logout", userAuthentication, UserLogout);
app.route("/auth/profile",).get(userAuthentication, GetProfile).put(userAuthentication, UpdateProfile);
app.post("/auth/send-otp", userAuthentication, SendAuthOtp);
app.post("/auth/verify-otp", userAuthentication, VerifyAuthOtp);
app.post("/auth/set-pin", userAuthentication, SetLoginPin);
app.post("/auth/verify-pin", userAuthentication, VerifyLoginPin);

app.get("/stocks", userAuthentication, async (req, res) => {
    console.log("Connected to database");
    const connection = await pool.getConnection();
    try {
        const [rows] = await connection.query<RowDataPacket[][]>("SELECT * FROM stocks WHERE status='active'");
        res.status(StatusCodes.OK).json({ message: "Successful fetch", data: rows })
    } catch (error) {
        console.error("[ERROR]:[/stocks]:[METHOD:GET] ", error)
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Something went wrong" })
    }
    finally {
        connection.release();
    }
})

// app.post("/oauth", UserLoginUsingSocial);


// admin routes

app.post("/api/login/admin", AdminLogin)
app.post("/api/logout/admin", AdminLogout)
app.post("/api/admin", adminAuthentication, ValidateAdmin)

app.post("/api/stock/add", adminAuthentication, CreateStock)
app.get("/api/stocks", adminAuthentication, GetStocks)
app.delete("/api/stock/:id", adminAuthentication, DeleteStock)

app.get("/api/users", adminAuthentication, GetAllUsers)

app.get("/api/stats", async (req, res) => {
    const connection = await pool.getConnection();
    console.log("Connected to database");
    try {
        const [rows] = await connection.query<RowDataPacket[][]>(`
SELECT 
    COUNT(*) AS totalUsers,
    COALESCE(SUM(status = 'active'), 0) AS activeUsers,
    COALESCE(SUM(status = 'suspended'), 0) AS suspendedUsers,
    COALESCE(SUM(status = 'deleted'), 0) AS deletedUsers,
    COALESCE(SUM(balance), 0) AS totalBalance,
    COALESCE(SUM(withdraw_able), 0) AS withdrawableBalance
FROM users;

SELECT
    COUNT(*) AS totalStocks,
    COALESCE(SUM(status='active'), 0) AS activeStocks,
    COALESCE(SUM(status='deleted'), 0) AS deletedStocks
FROM stocks;
SELECT
    COALESCE(SUM(status='active' AND duration='1m'), 0) AS active1mOrders,
    COALESCE(SUM(status='active' AND duration='3m'), 0) AS active3mOrders,
    COALESCE(SUM(status='active' AND duration='5m'), 0) AS active5mOrders,
    COALESCE(SUM(status='active' AND duration='10m'), 0) AS active10mOrders,
    COALESCE(SUM(status!='active'), 0) AS totalExecutedOrders
FROM orders;

SELECT COUNT(*) AS pendingDeposits FROM deposits WHERE status='pending';
SELECT COUNT(*) AS pendingWithdrawals FROM withdraws WHERE status='pending';
`)

        // flatten all results into one object
        const result: Record<string, number> = {};

        rows.forEach((resultSet) => {
            const row = resultSet[0];
            Object.entries(row).forEach(([key, value]) => {
                result[key] = Number(value); // ensure number type
            });
        });



        return res.status(StatusCodes.OK).json({
            data: result
        });
        // return res.status(StatusCodes.OK).json({ message: "Successful fetch", data: rows[0] })

    } catch (error) {
        console.log(error)
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: "Something went wrong" })
    }
    finally {
        connection.release();
    }
})

app.use("/api/upload", Uploader);


app.route("/api/deposit/setting").get(adminAuthentication, GetDepositSetting).put(adminAuthentication, UpdateDepositSetting)
app.route("/api/withdraw/setting").get(adminAuthentication, GetWithdrawSetting).put(adminAuthentication, UpdateWithdrawSetting)


// START SERVER
const start = async () => {
    try {
        await InitialStep()
        // Log WebSocket server status
        httpServer.listen(PORT, () => {
            console.log(`Server is listening on port ${PORT}...`)
            console.log("WebSocket server is running and listening on port 🔌🔌🔌", PORT)
        });
    } catch (error) {
        console.log(error);
    }
};
start();