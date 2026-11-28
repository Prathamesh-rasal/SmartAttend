# 🏢 PSquare Biometric – Faculty Attendance Management System

A smart and secure **Biometric-Based Faculty Attendance Management System** that automates faculty attendance using Face Recognition and GPS-Based Location Verification.

The system allows faculty members to mark their attendance after successful facial verification and campus location validation. Administrators can manage faculty records, monitor attendance, track working hours, and generate attendance reports through a centralized dashboard.

## 🌐 Live Demo

| Application | Live Link |
|---|---|
| 👨‍💼 Admin Panel | [PSquare Admin](https://biometric-admin.onrender.com) |
| 👨‍🏫 Faculty Panel | [PSquare User](https://biometric-user.onrender.com) |
| 💻 GitHub Repository | [View Source Code](https://github.com/Prathamesh-rasal/Biometric) |

## 📸 Project Screenshots

### 1. Admin Dashboard
![Admin Dashboard](Screenshots/Admin_Dashboard.png)

### 2. Add Faculty
![Add Faculty](Screenshots/Add_User.png)

### 3. Set Campus Location
![Set Campus Location](Screenshots/Set_Location.png)

### 4. Faculty Dashboard
![User Dashboard](Screenshots/User_Dashboard.png)

### 5. Face Recognition & Attendance
![Mark Attendance](Screenshots/Mark_Attendance.png)

## 🚀 Key Features

### 👨‍💼 Admin Module

- Secure Admin Registration and Login
- Admin Dashboard
- Add and Manage Faculty Members
- Store and Manage Faculty Details
- Register Faculty Face Features
- Set Campus Location using GPS Coordinates
- Configure Authorized Campus Radius
- View Faculty Attendance Records
- Monitor Check-in and Check-out Times
- Calculate Daily Working Hours
- Track Present, Late, Half-Day and Absent Status
- Attendance Analytics and Charts
- Generate Attendance Reports
- Export Attendance Reports in Excel and PDF

### 👨‍🏫 Faculty (User) Module

- Faculty Dashboard
- Automatic Face Detection
- Face Recognition using 128-Dimensional Face Features
- GPS-Based Location Verification
- Campus Radius Validation
- Automatic Camera Activation
- Facial Feature Matching
- Secure Attendance Check-in
- Attendance Check-out
- Automatic Working Hours Calculation
- View Attendance History
- Check Daily Attendance Status

## ⚙️ How the System Works

1. **Admin Registration:** The administrator registers and accesses the admin dashboard.
2. **Faculty Registration:** Admin adds faculty details and registers their facial features.
3. **Campus Configuration:** Admin sets the campus GPS coordinates and authorized radius.
4. **Location Verification:** Faculty accesses the attendance page, and the system checks their current GPS location.
5. **Face Recognition:** If the location is within the authorized radius, the camera activates and detects the faculty member's face.
6. **Face Matching:** The system extracts 128-dimensional facial features and compares them with registered face data.
7. **Attendance Marking:** After successful verification, the faculty member can mark Check-in or Check-out.
8. **Attendance Storage:** Attendance details and working hours are stored in MongoDB.
9. **Attendance Monitoring:** Admin can view attendance records, analytics and generate reports.

## 🛠️ Technologies Used

| Technology | Purpose |
|---|---|
| HTML5 | Web Page Structure |
| CSS3 | Styling and Design |
| JavaScript | Client-Side Functionality |
| EJS | Dynamic Web Pages |
| Node.js | Backend Runtime |
| Express.js | Server-Side Framework |
| MongoDB | Database |
| Mongoose | Database Management |
| Passport.js | Authentication |
| bcrypt | Password Hashing |
| Face Recognition | Facial Verification |
| Geolocation API | GPS Location Verification |
| Git & GitHub | Version Control |
| Render | Application Deployment |

## 🗄️ Database

The application uses MongoDB to manage and store:

- Admin Information
- Faculty Information
- Registered Facial Features
- Campus Location Details
- Attendance Records
- Check-in and Check-out Information
- Daily Working Hours

## 📂 Project Structure

```text
Biometric/
│
├── Admin/
│   ├── models/
│   ├── routes/
│   ├── views/
│   ├── public/
│   ├── app.js
│   └── package.json
│
├── User/
│   ├── models/
│   ├── routes/
│   ├── views/
│   ├── public/
│   ├── app.js
│   └── package.json
│
├── Screenshots/
│   ├── Add_User.png
│   ├── Admin_Dashboard.png
│   ├── Mark_Attendance.png
│   ├── Set_Location.png
│   └── User_Dashboard.png
│
├── .gitignore
└── README.md
```

*Note: The structure is illustrative; actual subfolders may differ.*

## 💻 Installation and Setup

### Prerequisites

- Node.js and npm
- MongoDB Atlas account or local MongoDB
- Git
- Visual Studio Code

### Step 1: Clone Repository

```bash
git clone https://github.com/Prathamesh-rasal/Biometric.git
```

### Step 2: Navigate to Project

```bash
cd Biometric
```

### Step 3: Install Admin Dependencies

```bash
cd Admin
npm install
```

### Step 4: Install User Dependencies

```bash
cd ../User
npm install
```

### Step 5: Configure Environment Variables

Create the required `.env` files according to the Admin and User application configurations.

Example:

```env
MONGO_URI=your_mongodb_connection_string
SESSION_SECRET=your_session_secret
PORT=3000
```

Configure any additional environment variables required by your application.

**Important:** Never upload `.env` files, database credentials or secret keys to GitHub.

### Step 6: Run the Applications

Start the Admin application:

```bash
cd Admin
npm start
```

Start the User application in a separate terminal:

```bash
cd User
npm start
```

Use the ports configured in the respective applications.

## 🔐 Security Features

- Password hashing using bcrypt.
- Authentication and session management.
- Facial feature-based identity verification.
- GPS-based campus location validation.
- Restricted attendance marking outside the authorized radius.
- Database-based attendance management.

## 🎯 Project Objectives

- Automate faculty attendance management.
- Reduce manual attendance errors.
- Improve attendance tracking efficiency.
- Prevent unauthorized attendance marking.
- Provide accurate working hour calculations.
- Simplify attendance monitoring and reporting.

## 🔮 Future Enhancements

- Facial Liveness Detection.
- Blink Detection for improved anti-spoofing.
- Enhanced GPS Location Accuracy.
- Real-Time Attendance Notifications.
- Advanced Attendance Analytics.
- Mobile Application Integration.

## 👨‍💻 Developer

**Prathamesh Rasal**

B.Tech – Artificial Intelligence and Data Science

- GitHub: [Prathamesh-rasal](https://github.com/Prathamesh-rasal)
- Project: [PSquare Biometric](https://github.com/Prathamesh-rasal/Biometric)

---

## ⭐ Support

If you find this project useful, please consider giving this repository a ⭐ on GitHub.

**Built with ❤️ by Prathamesh Rasal**
