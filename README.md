HR-ONE — HR Management System
Overview

HR-ONE is a full-stack Human Resource Management System (HRMS) built with Node.js, Express, MySQL, and EJS.
It allows managing employees, departments, designations, appointment letters, and user accounts with email verification and OTP-based registration.

Key features include:

Employee management (add, edit, delete, view)

Department & designation management

OTP-based email verification for registration and password reset

Appointment letter generation as PDF

Session-based authentication

Password management (change/reset)

Dashboard and profile pages

Responsive UI (HTML, CSS, EJS templates)

Flash messages for success/error notifications

🛠 Tech Stack

Backend: Node.js, Express.js

Database: MySQL / MariaDB

Authentication: Express-session, bcrypt

File Uploads: Multer

Email: Nodemailer (Gmail SMTP)

PDF Generation: PDFKit

Frontend: EJS, HTML, CSS

Other: Connect-flash, CORS, body-parser

💾 Prerequisites

Node.js (v18+ recommended) ✅ includes npm

MySQL or MariaDB

A Gmail account for email OTP (App Password recommended if 2FA is enabled)
Folder Structure
HR-ONE/
│
├─ public/              # Static assets (CSS, JS, images, letters PDFs)
│   └─ letters/         # Generated appointment letters
│
├─ views/               # EJS templates
│
├─ server.js            # Main server file
├─ db.js                # Database connection
├─ package.json         # Node dependencies
├─ package-lock.json
├─ .env                 # Environment variables
└─ README.md
