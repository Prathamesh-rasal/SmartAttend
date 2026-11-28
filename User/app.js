require("dotenv").config();

const express = require('express');
const app = express();
const mongoose = require('mongoose');

const path = require('path');
const ejsMate = require('ejs-mate');
const methodOverride = require("method-override");
const session = require('express-session');
const flash = require('connect-flash');

const Admin = require("./models/admin");
const User = require("./models/user");
const Attendance = require("./models/attendance");
const { checkLocation, checkCampusLocation, checkFace, findMatchingUser } = require('./utils/locationFace');
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");

app.set('view engine', 'ejs');
app.set("query parser", "extended");
app.set('views', path.join(__dirname, 'views'));
app.engine('ejs', ejsMate);
app.use(express.static(path.join(__dirname, '/public')));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(methodOverride("_method"));
app.use(express.static("public"));

const url = process.env.MONGO_URI;

async function main() {
    await mongoose.connect(url);
    console.log("Connected to Database (User Module)");
}

main().catch((err) => {
    console.error("MongoDB connection error:", err);
});

const sessionOptions = {
    secret: "ugygjuhykj_user_secret",
    resave: false,
    saveUninitialized: true,
    cookie: {
        expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
        maxAge: 7 * 24 * 60 * 60 * 1000,
        HttpOnly: true
    },
};

app.use(session(sessionOptions));
app.use(flash());

app.use((req, res, next) => {
    res.locals.success = req.flash('success');
    res.locals.error = req.flash('error');
    res.locals.userId = req.session.userId || null;
    next();
});

// Helper to convert "HH:mm" to minutes from midnight
function timeToMinutes(timeStr) {
    if (!timeStr) return 0;
    const [hours, minutes] = timeStr.split(":").map(Number);
    return hours * 60 + minutes;
}

// Helper to format Date in Asia/Kolkata timezone
function formatTimeKolkata(dateObj) {
    if (!dateObj) return "--";
    return new Date(dateObj).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    });
}

function getTodayKolkata() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(new Date());
}

// ================= STEP 1: LOCATION VERIFICATION ROUTE =================

app.post('/verify-location', async (req, res) => {
    try {
        const { latitude, longitude } = req.body;

        if (
            latitude === undefined || latitude === null || latitude === "" ||
            longitude === undefined || longitude === null || longitude === ""
        ) {
            return res.status(400).json({
                success: false,
                message: "GPS latitude and longitude coordinates are required."
            });
        }

        const result = await checkCampusLocation(latitude, longitude);

        if (!result.isValid) {
            return res.json({
                success: false,
                insideRadius: false,
                distance: result.distance,
                radius: result.radius,
                message: result.message || "Location verification failed: You are outside the campus boundary."
            });
        }

        return res.json({
            success: true,
            insideRadius: true,
            distance: result.distance,
            radius: result.radius,
            message: result.message || "Location verified. You are within the permitted campus radius."
        });

    } catch (err) {
        console.error("Error in /verify-location:", err);
        return res.status(500).json({
            success: false,
            message: "Internal server error during location verification."
        });
    }
});

// ================= STEP 2: AUTOMATIC FACE RECOGNITION (MATCH USER) =================

app.post('/api/recognize-user', async (req, res) => {
    try {
        const { face_features, latitude, longitude } = req.body;

        if (!face_features) {
            return res.status(400).json({
                success: false,
                message: "Face features descriptor is required."
            });
        }

        // Verify location first
        if (latitude !== undefined && longitude !== undefined && latitude !== "" && longitude !== "") {
            const locCheck = await checkCampusLocation(latitude, longitude);
            if (!locCheck.isValid) {
                return res.json({
                    success: false,
                    locationError: true,
                    message: locCheck.message || "Location verification failed: You are outside campus boundary."
                });
            }
        }

        // Compare extracted face encoding with registered users in MongoDB
        const user = await findMatchingUser(face_features);

        if (!user) {
            return res.json({
                success: false,
                notRecognized: true,
                message: "User Not Recognized. Please make sure you are registered."
            });
        }

        // Check user's attendance status for today in Asia/Kolkata
        const today = getTodayKolkata();
        const attendance = await Attendance.findOne({
            userId: user._id,
            date: today
        });

        const hasCheckedIn = !!attendance;
        const hasCheckedOut = !!(attendance && attendance.checkOut);

        const canCheckIn = !hasCheckedIn;
        const canCheckOut = hasCheckedIn && !hasCheckedOut;
        const alreadyCompleted = hasCheckedIn && hasCheckedOut;

        return res.json({
            success: true,
            matched: true,
            user: {
                _id: user._id,
                username: user.username,
                department: user.department,
                email: user.email
            },
            attendanceStatus: {
                hasCheckedIn,
                hasCheckedOut,
                canCheckIn,
                canCheckOut,
                alreadyCompleted,
                checkInTime: hasCheckedIn ? formatTimeKolkata(attendance.checkIn) : null,
                checkOutTime: hasCheckedOut ? formatTimeKolkata(attendance.checkOut) : null,
                status: attendance ? attendance.status : null,
                workingMinutes: attendance ? attendance.workingMinutes : 0
            }
        });

    } catch (err) {
        console.error("Error in /api/recognize-user:", err);
        return res.status(500).json({
            success: false,
            message: "Server error during face matching."
        });
    }
});

// ================= STEP 3: DYNAMIC CHECK-IN / CHECK-OUT RECORDING =================

app.post('/recordAttendance', async (req, res) => {
    try {
        const { userId, action, latitude, longitude } = req.body;

        if (!userId || !action) {
            return res.status(400).json({
                success: false,
                message: "User ID and action (check-in/check-out) are required."
            });
        }

        // 1. Verify location again on server
        if (latitude !== undefined && longitude !== undefined && latitude !== "" && longitude !== "") {
            const locCheck = await checkCampusLocation(latitude, longitude);
            if (!locCheck.isValid) {
                return res.json({
                    success: false,
                    locationError: true,
                    message: locCheck.message || "Location does not match permitted campus boundary."
                });
            }
        }

        // 2. Fetch User
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User record not found."
            });
        }

        const today = getTodayKolkata();
        const now = new Date();

        let attendance = await Attendance.findOne({
            userId: user._id,
            date: today
        });

        // 3. Process Action
        if (action === "check-in") {
            if (attendance) {
                return res.json({
                    success: false,
                    message: "Check-in is already recorded for today."
                });
            }

            const currentMinutes = timeToMinutes(
                new Intl.DateTimeFormat("en-GB", {
                    timeZone: "Asia/Kolkata",
                    hour: "2-digit",
                    minute: "2-digit",
                    hourCycle: "h23"
                }).format(now)
            );

            const startMinutes = timeToMinutes(user.start_working_time || "09:00");
            const status = currentMinutes > startMinutes ? "Late" : "Present";

            attendance = await Attendance.create({
                userId: user._id,
                date: today,
                checkIn: now,
                checkOut: null,
                status,
                workingMinutes: 0
            });

            // Set session for user
            req.session.userId = user._id.toString();
            req.session.lastAttendance = {
                id: attendance._id.toString(),
                type: "Check-In"
            };

            return res.json({
                success: true,
                type: "Check-In",
                redirectUrl: "/attendance-success"
            });

        } else if (action === "check-out") {
            if (!attendance) {
                return res.json({
                    success: false,
                    message: "No check-in record found for today. Please check-in first."
                });
            }

            if (attendance.checkOut) {
                return res.json({
                    success: false,
                    message: "Check-out is already completed for today."
                });
            }

            // Calculate working minutes
            const elapsedMs = now.getTime() - new Date(attendance.checkIn).getTime();
            const workingMinutes = Math.max(0, Math.floor(elapsedMs / 60000));

            const startMinutes = timeToMinutes(user.start_working_time || "09:00");
            const endMinutes = timeToMinutes(user.end_working_time || "17:00");

            const expectedMinutes =
                endMinutes > startMinutes
                    ? endMinutes - startMinutes
                    : endMinutes + 1440 - startMinutes;

            let status;
            if (workingMinutes < expectedMinutes / 2) {
                status = "Half-Day";
            } else if (attendance.status === "Late") {
                status = "Late";
            } else {
                status = "Present";
            }

            attendance.checkOut = now;
            attendance.workingMinutes = workingMinutes;
            attendance.status = status;

            await attendance.save();

            // Set session for user
            req.session.userId = user._id.toString();
            req.session.lastAttendance = {
                id: attendance._id.toString(),
                type: "Check-Out"
            };

            return res.json({
                success: true,
                type: "Check-Out",
                redirectUrl: "/attendance-success"
            });

        } else {
            return res.status(400).json({
                success: false,
                message: "Invalid attendance action."
            });
        }

    } catch (err) {
        console.error("Error in /recordAttendance:", err);
        return res.status(500).json({
            success: false,
            message: "Server error recording attendance."
        });
    }
});

// ================= STEP 4: ATTENDANCE SUCCESS PAGE =================

app.get('/attendance-success', async (req, res) => {
    try {
        if (!req.session.userId || !req.session.lastAttendance) {
            return res.redirect("/markAttendance");
        }

        const user = await User.findById(req.session.userId);
        const attendance = await Attendance.findById(req.session.lastAttendance.id);

        if (!user || !attendance) {
            return res.redirect("/markAttendance");
        }

        const attendanceType = req.session.lastAttendance.type;
        const recordTime = attendanceType === "Check-In"
            ? formatTimeKolkata(attendance.checkIn)
            : formatTimeKolkata(attendance.checkOut);

        res.render("menu/attendance_success.ejs", {
            user,
            attendance,
            attendanceType,
            recordTime
        });

    } catch (err) {
        console.error("attendance-success view error:", err);
        res.redirect("/markAttendance");
    }
});

// ================= USER ATTENDANCE HISTORY / DASHBOARD =================

app.get(['/home', '/user/dashboard'], async (req, res) => {
    try {
        if (!req.session.userId) {
            req.flash("error", "Please mark attendance first to view your dashboard and history.");
            return res.redirect("/markAttendance");
        }

        const user = await User.findById(req.session.userId);
        if (!user) {
            req.session.userId = null;
            return res.redirect("/markAttendance");
        }

        const today = getTodayKolkata();

        const attendanceRecords = await Attendance.find({
            userId: user._id
        }).sort({ date: -1 });

        const todayAttendance =
            attendanceRecords.find(record => record.date === today) || null;

        const presentDays = attendanceRecords.filter(r => r.status === "Present").length;
        const lateDays = attendanceRecords.filter(r => r.status === "Late").length;
        const absentDays = attendanceRecords.filter(r => r.status === "Absent").length;
        const halfDays = attendanceRecords.filter(r => r.status === "Half-Day").length;
        const totalWorkingMinutes = attendanceRecords.reduce((total, r) => total + (r.workingMinutes || 0), 0);

        return res.render("menu/home", {
            user,
            attendanceRecords,
            todayAttendance,
            today,
            presentDays,
            lateDays,
            absentDays,
            halfDays,
            totalWorkingMinutes
        });

    } catch (error) {
        console.error("Home dashboard error:", error);
        return res.status(500).send("Unable to load dashboard");
    }
});

// ================= USER EXPORT EXCEL & PDF =================

app.get("/user/attendance/export/excel", async (req, res) => {
    try {
        if (!req.session.userId) return res.redirect("/markAttendance");

        const user = await User.findById(req.session.userId);
        if (!user) return res.status(404).send("User not found");

        const attendanceRecords = await Attendance.find({ userId: user._id }).sort({ date: -1 });

        const workbook = new ExcelJS.Workbook();
        workbook.creator = "PSquare Biometric Attendance";
        const sheet = workbook.addWorksheet("My Attendance");

        sheet.columns = [
            { header: "Date", key: "date", width: 16 },
            { header: "Check-in", key: "checkIn", width: 18 },
            { header: "Check-out", key: "checkOut", width: 18 },
            { header: "Working Hours", key: "workingHours", width: 18 },
            { header: "Status", key: "status", width: 16 }
        ];

        sheet.addRows(
            attendanceRecords.map(record => ({
                date: record.date || "",
                checkIn: formatTimeKolkata(record.checkIn),
                checkOut: formatTimeKolkata(record.checkOut),
                workingHours: `${Math.floor((record.workingMinutes || 0) / 60)}h ${(record.workingMinutes || 0) % 60}m`,
                status: record.status || "Unknown"
            }))
        );

        sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF198754" } };

        const safeName = String(user.username || "user").replace(/[^a-z0-9_-]/gi, "_");
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${safeName}_attendance.xlsx"`);

        await workbook.xlsx.write(res);
        res.end();

    } catch (error) {
        console.error("User Excel export error:", error);
        if (!res.headersSent) res.status(500).send("Unable to export Excel.");
    }
});

app.get("/user/attendance/export/pdf", async (req, res) => {
    try {
        if (!req.session.userId) return res.redirect("/markAttendance");

        const user = await User.findById(req.session.userId);
        if (!user) return res.status(404).send("User not found");

        const attendanceRecords = await Attendance.find({ userId: user._id }).sort({ date: -1 });

        const safeName = String(user.username || "user").replace(/[^a-z0-9_-]/gi, "_");
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${safeName}_attendance.pdf"`);

        const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 35 });
        doc.pipe(res);

        doc.fontSize(20).font("Helvetica-Bold").text("Biometric Attendance Report", { align: "center" });
        doc.moveDown(0.5);
        doc.fontSize(11).font("Helvetica").text(`Name: ${user.username || "-"}`);
        doc.text(`Department: ${user.department || "-"}`);
        doc.text(`Report generated: ${new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}`);
        doc.moveDown();

        attendanceRecords.forEach((record, index) => {
            if (doc.y > 500) doc.addPage();
            const mins = record.workingMinutes || 0;
            doc.fontSize(10).text(
                `${index + 1}. Date: ${record.date || "--"} | Check-in: ${formatTimeKolkata(record.checkIn)} | Check-out: ${formatTimeKolkata(record.checkOut)} | Status: ${record.status || "--"} | Hours: ${Math.floor(mins / 60)}h ${mins % 60}m`
            );
            doc.moveDown(0.3);
        });

        if (attendanceRecords.length === 0) {
            doc.text("No attendance records found.");
        }

        doc.end();

    } catch (error) {
        console.error("User PDF export error:", error);
        if (!res.headersSent) res.status(500).send("Unable to export PDF.");
    }
});

// ================= DEFAULT LANDING PAGE & STATIC VIEWS =================

app.get('/', (req, res) => {
    res.render("menu/markAttendance.ejs");
});

app.get('/markAttendance', (req, res) => {
    res.render("menu/markAttendance.ejs");
});

app.get('/about', (req, res) => {
    res.render("menu/about.ejs");
});

app.get('/login', (req, res) => {
    res.redirect("/markAttendance");
});

app.post('/login', (req, res) => {
    res.redirect("/markAttendance");
});

app.get('/logout', (req, res) => {
    req.session.userId = null;
    res.redirect("/markAttendance");
});

app.listen(8080, () => {
    console.log(`User module app listening on port 8080`);
});
