require("dotenv").config();

const express = require('express');
const app = express();
const mongoose = require('mongoose');

const path = require('path');
const ejsMate = require('ejs-mate');
const methodOverride = require("method-override");
const session = require('express-session');
const flash = require('connect-flash');

const User = require("./models/user");
const Admin = require("./models/admin");
const Attendance = require("./models/attendance");
const bcrypt = require("bcrypt");
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const { checkLocation, checkCampusLocation, checkFace, findMatchingUser } = require('./utils/locationFace');

app.set('view engine', 'ejs');
app.set("query parser", "extended");
app.set('views', path.join(__dirname, 'views'));
app.engine('ejs', ejsMate);
app.use(express.static(path.join(__dirname, '/public')));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(express.json({ limit: "10mb" }));
app.use(methodOverride("_method"));
app.use(express.static("public"));

const url = process.env.MONGO_URI;

async function main() {
    await mongoose.connect(url);
    console.log("Connected to Database (Admin Module)");
}

main().catch((err) => {
    console.error("MongoDB connection error:", err);
});

const sessionOptions = {
    secret: "ugygjuhykj_admin_secret",
    resave: false,
    saveUninitialized: true,
    cookie: {
        expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
        maxAge: 7 * 24 * 60 * 60 * 1000,
        httpOnly: true
    },
};

app.use(session(sessionOptions));
app.use(flash());

app.use((req, res, next) => {
    res.locals.success = req.flash('success');
    res.locals.error = req.flash('error');
    res.locals.adminId = req.session.adminId || null;
    next();
});

// Middleware to protect admin routes
function requireAdminLogin(req, res, next) {
    if (!req.session || !req.session.adminId) {
        req.flash("error", "Please login as admin first.");
        return res.redirect("/login");
    }
    next();
}

// ================= AUTHENTICATION ROUTES =================

app.get('/signup', (req, res) => {
    if (req.session.adminId) return res.redirect("/home");
    res.render("users/signup.ejs");
});

app.post('/signup', async (req, res) => {
    try {
        let { username, contact, password } = req.body;
        if (!username || !contact || !password) {
            req.flash("error", "All fields are required.");
            return res.redirect("/signup");
        }

        const existingName = await Admin.findOne({ username: username.trim() });
        const existingContact = await Admin.findOne({ contact: Number(contact) });

        if (existingName || existingContact) {
            req.flash("error", "Admin already exists with this name or contact number!");
            return res.redirect("/signup");
        }

        const hashedPassword = await bcrypt.hash(password, 12);
        const newAdmin = new Admin({
            username: username.trim(),
            contact: Number(contact),
            password: hashedPassword
        });

        await newAdmin.save();
        req.session.adminId = newAdmin._id.toString();
        req.flash("success", "Admin account created successfully!");
        res.redirect("/home");

    } catch (err) {
        console.error("Admin signup error:", err);
        req.flash("error", "Failed to create account. Please try again.");
        res.redirect("/signup");
    }
});

app.get('/login', (req, res) => {
    if (req.session.adminId) return res.redirect("/home");
    res.render("users/login.ejs");
});

app.post('/login', async (req, res) => {
    try {
        let { contact, password } = req.body;
        if (!contact || !password) {
            req.flash("error", "Contact and password are required.");
            return res.redirect("/login");
        }

        const checkContact = await Admin.findOne({ contact: Number(contact) });
        if (!checkContact) {
            req.flash("error", "Invalid contact number!");
            return res.redirect("/login");
        }

        const checkPassword = await bcrypt.compare(password, checkContact.password);
        if (!checkPassword) {
            req.flash("error", "Invalid password!");
            return res.redirect("/login");
        }

        req.session.adminId = checkContact._id.toString();
        req.flash("success", "Welcome back, " + checkContact.username + "!");
        res.redirect("/home");

    } catch (err) {
        console.error("Admin login error:", err);
        req.flash("error", "Something went wrong during login.");
        res.redirect("/login");
    }
});

app.get('/logout', (req, res) => {
    req.session.adminId = null;
    req.flash("success", "Logged out successfully!");
    res.redirect("/login");
});

// ================= ADMIN DASHBOARD =================

app.get(['/', '/home'], requireAdminLogin, async (req, res) => {
    try {
        const admin = await Admin.findById(req.session.adminId);
        if (!admin) {
            req.session.adminId = null;
            req.flash("error", "Admin not found. Please login again.");
            return res.redirect("/login");
        }

        const users = await User.find({ adminId: admin._id }).sort({ username: 1 });

        const today = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).format(new Date());

        const records = await Attendance.find({
            userId: { $in: users.map(user => user._id) },
            date: today
        });

        const todayStatus = {};
        const todayRecords = {};

        records.forEach(record => {
            const uid = String(record.userId);
            todayStatus[uid] = record.status;
            todayRecords[uid] = record;
        });

        let presentCount = 0;
        let absentCount = 0;
        let halfDayCount = 0;

        users.forEach(user => {
            const status = todayStatus[String(user._id)] || "Absent";
            if (status === "Present" || status === "Late") {
                presentCount++;
            } else if (status === "Half-Day") {
                halfDayCount++;
            } else {
                absentCount++;
            }
        });

        res.render("menu/home.ejs", {
            admin,
            users,
            totalUsers: users.length,
            todayStatus,
            todayRecords,
            presentCount,
            absentCount,
            halfDayCount,
            today
        });

    } catch (error) {
        console.error("Admin dashboard error:", error);
        res.status(500).send("Unable to load admin dashboard");
    }
});

// ================= CAMPUS LOCATION CONFIGURATION =================

app.get('/setLocation', requireAdminLogin, async (req, res) => {
    try {
        const admin = await Admin.findById(req.session.adminId);
        if (!admin) return res.redirect("/login");
        res.render("menu/setLocation.ejs", { admin });
    } catch (err) {
        console.error("setLocation GET error:", err);
        res.redirect("/home");
    }
});

app.post('/setLocation', requireAdminLogin, async (req, res) => {
    try {
        let { latitude, longitude, radius } = req.body;
        latitude = Number(latitude);
        longitude = Number(longitude);
        radius = Number(radius) || 100;

        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
            req.flash("error", "Invalid latitude or longitude values.");
            return res.redirect("/setLocation");
        }

        const admin = await Admin.findByIdAndUpdate(
            req.session.adminId,
            {
                $set: {
                    "campusLocation.latitude": latitude,
                    "campusLocation.longitude": longitude,
                    "campusLocation.radius": radius
                }
            },
            { new: true, runValidators: true }
        );

        if (!admin) return res.redirect("/login");

        req.flash("success", `Campus location updated successfully! (Radius: ${radius}m)`);
        res.redirect("/setLocation");

    } catch (err) {
        console.error("setLocation POST error:", err);
        req.flash("error", "Failed to update campus location.");
        res.redirect("/setLocation");
    }
});

// ================= ADD USER =================

app.get('/addUser', requireAdminLogin, (req, res) => {
    res.render("menu/add_user.ejs");
});

app.post("/addUser", requireAdminLogin, async (req, res) => {
    try {
        const {
            username,
            department,
            email,
            contact_number,
            password,
            face_features,
            start_working_time,
            end_working_time
        } = req.body;

        if (!username || !email || !contact_number || !password || !start_working_time || !end_working_time) {
            req.flash("error", "Please fill in all required user details.");
            return res.redirect("/addUser");
        }

        if (!face_features) {
            req.flash("error", "Please capture the user's face before adding.");
            return res.redirect("/addUser");
        }

        let features;
        try {
            features = typeof face_features === "string" ? JSON.parse(face_features) : face_features;
        } catch (e) {
            req.flash("error", "Invalid face feature encoding format.");
            return res.redirect("/addUser");
        }

        if (
            !Array.isArray(features) ||
            features.length !== 128 ||
            !features.every(v => Number.isFinite(v))
        ) {
            req.flash("error", "Face descriptor must contain exactly 128 numerical values.");
            return res.redirect("/addUser");
        }

        const existingUser = await User.findOne({ email: email.trim().toLowerCase() });
        if (existingUser) {
            req.flash("error", "Email is already registered by another user.");
            return res.redirect("/addUser");
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const newUser = new User({
            adminId: req.session.adminId,
            username: username.trim(),
            department: department.trim(),
            email: email.trim().toLowerCase(),
            contact_number: contact_number.trim(),
            password: hashedPassword,
            face_features: features,
            start_working_time,
            end_working_time
        });

        await newUser.save();
        req.flash("success", `User "${newUser.username}" added successfully!`);
        res.redirect("/home");

    } catch (error) {
        console.error("Add user error:", error);
        req.flash("error", "Failed to save user. Please check inputs.");
        res.redirect("/addUser");
    }
});

// ================= EDIT USER =================

app.get('/editUser/:id', requireAdminLogin, async (req, res) => {
    try {
        const user = await User.findOne({
            _id: req.params.id,
            adminId: req.session.adminId
        });

        if (!user) {
            req.flash("error", "User not found or access denied.");
            return res.redirect("/home");
        }

        res.render("menu/edit_user.ejs", { user });
    } catch (err) {
        console.error("editUser GET error:", err);
        req.flash("error", "Error loading user details.");
        res.redirect("/home");
    }
});

app.post('/editUser/:id', requireAdminLogin, async (req, res) => {
    try {
        const {
            username,
            department,
            email,
            contact_number,
            password,
            face_features,
            start_working_time,
            end_working_time
        } = req.body;

        const user = await User.findOne({
            _id: req.params.id,
            adminId: req.session.adminId
        });

        if (!user) {
            req.flash("error", "User not found.");
            return res.redirect("/home");
        }

        // Check email uniqueness if email changed
        if (email && email.trim().toLowerCase() !== user.email) {
            const emailExists = await User.findOne({
                email: email.trim().toLowerCase(),
                _id: { $ne: user._id }
            });
            if (emailExists) {
                req.flash("error", "Email already in use by another user.");
                return res.redirect(`/editUser/${user._id}`);
            }
            user.email = email.trim().toLowerCase();
        }

        if (username) user.username = username.trim();
        if (department) user.department = department.trim();
        if (contact_number) user.contact_number = contact_number.trim();
        if (start_working_time) user.start_working_time = start_working_time;
        if (end_working_time) user.end_working_time = end_working_time;

        // If new password provided, update it
        if (password && password.trim().length >= 6) {
            user.password = await bcrypt.hash(password.trim(), 12);
        }

        // If new face features captured, update them
        if (face_features && face_features.trim() !== "") {
            try {
                const features = JSON.parse(face_features);
                if (Array.isArray(features) && features.length === 128 && features.every(v => Number.isFinite(v))) {
                    user.face_features = features;
                }
            } catch (e) {
                console.error("Failed to parse updated face features:", e);
            }
        }

        await user.save();
        req.flash("success", `User "${user.username}" updated successfully!`);
        res.redirect("/home");

    } catch (err) {
        console.error("editUser POST error:", err);
        req.flash("error", "Failed to update user.");
        res.redirect(`/editUser/${req.params.id}`);
    }
});

// ================= DELETE USER =================

app.post('/deleteUser/:id', requireAdminLogin, async (req, res) => {
    try {
        const user = await User.findOne({
            _id: req.params.id,
            adminId: req.session.adminId
        });

        if (!user) {
            req.flash("error", "User not found or access denied.");
            return res.redirect("/home");
        }

        // Remove user's attendance records
        await Attendance.deleteMany({ userId: user._id });
        // Delete user
        await User.findByIdAndDelete(user._id);

        req.flash("success", `User "${user.username}" and associated attendance records deleted.`);
        res.redirect("/home");

    } catch (err) {
        console.error("deleteUser error:", err);
        req.flash("error", "Failed to delete user.");
        res.redirect("/home");
    }
});

// ================= INDIVIDUAL USER ATTENDANCE HISTORY =================

app.get('/admin/users/:userId/history', requireAdminLogin, async (req, res) => {
    try {
        const user = await User.findOne({
            _id: req.params.userId,
            adminId: req.session.adminId
        });

        if (!user) {
            req.flash("error", "User not found.");
            return res.redirect("/home");
        }

        const records = await Attendance.find({ userId: user._id }).sort({ date: -1 });

        const presentDays = records.filter(r => r.status === "Present").length;
        const lateDays = records.filter(r => r.status === "Late").length;
        const absentDays = records.filter(r => r.status === "Absent").length;
        const halfDays = records.filter(r => r.status === "Half-Day").length;
        const totalMinutes = records.reduce((sum, r) => sum + (r.workingMinutes || 0), 0);

        res.render("menu/user_history.ejs", {
            user,
            records,
            presentDays,
            lateDays,
            absentDays,
            halfDays,
            totalMinutes
        });

    } catch (err) {
        console.error("User history view error:", err);
        req.flash("error", "Error loading attendance history.");
        res.redirect("/home");
    }
});

// ================= EXPORT REPORTS =================

/* ADMIN: Download one user's Excel attendance history */
app.get("/admin/users/:userId/attendance.xlsx", requireAdminLogin, async (req, res) => {
    try {
        const user = await User.findOne({
            _id: req.params.userId,
            adminId: req.session.adminId
        });

        if (!user) return res.status(404).send("User not found");

        const records = await Attendance.find({ userId: user._id }).sort({ date: -1 });

        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet("Attendance History");

        sheet.columns = [
            { header: "Date", key: "date", width: 16 },
            { header: "Check In", key: "checkIn", width: 18 },
            { header: "Check Out", key: "checkOut", width: 18 },
            { header: "Working Hours", key: "workingHours", width: 18 },
            { header: "Status", key: "status", width: 16 }
        ];

        records.forEach(record => {
            const mins = record.workingMinutes || 0;
            sheet.addRow({
                date: record.date || "",
                checkIn: record.checkIn
                    ? new Date(record.checkIn).toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: true
                    })
                    : "--",
                checkOut: record.checkOut
                    ? new Date(record.checkOut).toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: true
                    })
                    : "--",
                workingHours: `${Math.floor(mins / 60)}h ${mins % 60}m`,
                status: record.status || "Unknown"
            });
        });

        sheet.getRow(1).font = { bold: true };

        const filename = `${String(user.username || "user").replace(/[^a-z0-9_-]/gi, "_")}_attendance.xlsx`;

        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

        await workbook.xlsx.write(res);
        res.end();

    } catch (err) {
        console.error("Admin Excel export error:", err);
        if (!res.headersSent) res.status(500).send("Excel download failed");
    }
});

/* ADMIN: Download one user's PDF attendance history */
app.get("/admin/users/:userId/attendance.pdf", requireAdminLogin, async (req, res) => {
    try {
        const user = await User.findOne({
            _id: req.params.userId,
            adminId: req.session.adminId
        });

        if (!user) return res.status(404).send("User not found");

        const records = await Attendance.find({ userId: user._id }).sort({ date: -1 });

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${String(user.username || "user").replace(/[^a-z0-9_-]/gi, "_")}_attendance.pdf"`
        );

        const pdf = new PDFDocument({ size: "A4", margin: 40 });
        pdf.pipe(res);

        pdf.fontSize(18).text("Attendance History Report", { align: "center" });
        pdf.moveDown();

        pdf.fontSize(10).text(`Name: ${user.username}`);
        pdf.text(`Email: ${user.email || "--"}`);
        pdf.text(`Department: ${user.department || "--"}`);
        pdf.text(`Report Generated: ${new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}`);
        pdf.moveDown();

        records.forEach((record, index) => {
            if (pdf.y > 700) pdf.addPage();

            const checkIn = record.checkIn
                ? new Date(record.checkIn).toLocaleTimeString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: true
                })
                : "--";

            const checkOut = record.checkOut
                ? new Date(record.checkOut).toLocaleTimeString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: true
                })
                : "--";

            const mins = record.workingMinutes || 0;
            pdf.fontSize(10).text(
                `${index + 1}. Date: ${record.date || "--"} | Check In: ${checkIn} | Check Out: ${checkOut} | Status: ${record.status || "--"} | Hours: ${Math.floor(mins / 60)}h ${mins % 60}m`
            );
            pdf.moveDown(0.3);
        });

        if (records.length === 0) {
            pdf.text("No attendance records found.");
        }

        pdf.end();

    } catch (err) {
        console.error("Admin PDF export error:", err);
        if (!res.headersSent) res.status(500).send("PDF download failed");
    }
});

// ================= ABOUT PAGE =================

app.get('/about', requireAdminLogin, (req, res) => {
    res.render("menu/about.ejs");
});

app.listen(3000, () => {
    console.log(`Admin module listening on port 3000`);
});
