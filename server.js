const express = require("express");
const bcrypt = require("bcrypt");
const session = require("express-session");
const dotenv = require("dotenv");
const bodyParser = require("body-parser");
const multer = require("multer");
const nodemailer = require("nodemailer");
const connection = require("./db.js");
const PDFDocument = require("pdfkit");
const cors = require('cors');
const flash = require("connect-flash");
const fs = require("fs");
const path = require("path");

dotenv.config();
const app = express();
app.set("view engine", "ejs");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const upload = multer({ storage: multer.memoryStorage() });
app.use(cors());
app.use(express.static(__dirname + "/public"));
app.use(express.static(__dirname + "/views"));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(flash());

app.use(
  session({
    secret: process.env.SESSION_SECRET || "your-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000, secure: false },
  })
);

const lettersDir = path.join(__dirname, "public", "letters");
if (!fs.existsSync(lettersDir)) {
  fs.mkdirSync(lettersDir, { recursive: true });
}

app.use((req, res, next) => {
  res.locals.success_msg = req.flash("success_msg");
  res.locals.error_msg = req.flash("error_msg");
  next();
});

app.use((req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  next();
});

app.use((req, res, next) => {
  console.log("🌐 Session at start of request:", req.session);
  next();
});

const validDesignation = ["Manager", "Intern"];

const validateEmail = (email) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

const validatePassword = (password) => {
  const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
  return passwordRegex.test(password);
};

const generateOTP = () => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

const sendOTPEmail = async (email, otp) => {
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: email,
    subject: "Email Verification OTP",
    text: `Your OTP for email verification is: ${otp}. This code expires in 10 minutes.`,
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log(`OTP sent to ${email}`);
  } catch (error) {
    console.error("Error sending OTP email:", error);
    throw new Error("Failed to send OTP email");
  }
};

app.get("/", (req, res) => {
  res.redirect("/create.html");
});

app.get("/registered.html", (req, res) => {
  res.sendFile(__dirname + "/public/registered.html");
});

function isAuthenticated(req, res, next) {
  console.log("Checking session in isAuthenticated middleware:", req.session);
  if (req.session.user) {
    return next();
  }
  return res.redirect("/login.html");
}

app.get("/dashboard", isAuthenticated, (req, res) => {
  console.log("Accessing dashboard, current session:", req.session);
  res.render("dashboard", { user: req.session.user });
});

app.get("/check-session", (req, res) => {
  console.log("Checking session for /check-session:", req.session);
  if (req.session.user) {
    res.status(200).json({ valid: true });
  } else {
    res.status(401).json({ valid: false });
  }
});

app.get('/settings', async (req, res) => {
  const [departments] = await connection.query('SELECT * FROM department');
 
  const [designations] = await connection.query(`
    SELECT designation.id, designation.name, department.name AS department_name
    FROM designation
    JOIN department ON designation.department_id = department.id`);

  res.render('settings', {departments, designations });
});

app.get("/employee-list", isAuthenticated, async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 8;
  const offset = (page - 1) * limit;

  try {
    const [employees] = await connection.query(`
      SELECT employee.id, employee.name, employee.email,
             department.name AS department,
             designation.name AS designation
      FROM employee
      JOIN department ON employee.department_id = department.id
      JOIN designation ON employee.designation_id = designation.id
      LIMIT ? OFFSET ?
    `, [limit, offset]);

    const [countResult] = await connection.query("SELECT COUNT(*) as count FROM employee");
    const totalEmployees = countResult[0].count;
    const totalPages = Math.ceil(totalEmployees / limit);

    res.render("employee-list", {
      user: req.session.user,
      employees,
      currentPage: page,
      totalPages
    });
  } catch (err) {
    console.error("Error fetching employees:", err);
    res.status(500).send("Failed to load employee list");
  }
});


app.get("/employee/view/:id", isAuthenticated, async (req, res) => {
  const { id } = req.params;

  try {
    const [[employee]] = await connection.query(`
      SELECT employee.*, department.name AS department, designation.name AS designation, manager.name AS report_to_name
      FROM employee
      JOIN department ON employee.department_id = department.id
      JOIN designation ON employee.designation_id = designation.id
      LEFT JOIN employee manager ON employee.report_to_id = manager.id
      WHERE employee.id = ?`, [id]);

    res.render("view-employee", { employee });
  } catch (err) {
    console.error("Error fetching employee profile:", err);
    res.status(500).send("Error loading employee profile");
  }
});

app.get("/employee/edit/:id", isAuthenticated, async (req, res) => {
  const { id } = req.params;
  try {
    const [[employee]] = await connection.query(`
      SELECT * FROM employee WHERE id = ?
    `, [id]);

    const [departments] = await connection.query("SELECT * FROM department");
    const [designations] = await connection.query("SELECT * FROM designation");
    const [allEmployees] = await connection.query("SELECT id, name FROM employee");

    res.render("edit-employee", {
      employee,
      departments,
      designations,
      allEmployees
    });
  } catch (err) {
    console.error("Error loading edit form:", err);
    res.status(500).send("Failed to load employee data.");
  }
});

app.get("/employee/delete/:id", isAuthenticated, async (req, res) => {
  const { id } = req.params;
  try {
    await connection.query("DELETE FROM employee WHERE id = ?", [id]);
    res.redirect("/employee-list");
  } catch (err) {
    console.error("Error deleting employee:", err);
    res.status(500).send("Failed to delete employee");
  }
});

app.get("/employee/appraisal-calculator/:id", isAuthenticated, async (req, res) => {
  const { id } = req.params;

  try {
    const [[employee]] = await connection.query(`
      SELECT employee.id, employee.name, employee.salary
      FROM employee
      WHERE employee.id = ?`, [id]);

    if (!employee) {
      return res.status(404).send("Employee not found");
    }

    res.render("appraisalCalculator", { employee });
  } catch (err) {
    console.error("Error fetching employee for appraisal:", err);
    res.status(500).send("Error loading appraisal calculator");
  }
});

app.get("/employee/appointment-letter/:id", isAuthenticated, async (req, res) => {
  const { id } = req.params;

  try {
    const [[employee]] = await connection.query(`
      SELECT employee.*, department.name AS department, designation.name AS designation
      FROM employee
      JOIN department ON employee.department_id = department.id
      JOIN designation ON employee.designation_id = designation.id
      WHERE employee.id = ?`, [id]);

    if (!employee) {
      return res.status(404).send("Employee not found");
    }

    const pdfPath = path.join(__dirname, "public", "letters", `Appointment_Letter_${employee.name.replace(/\s+/g, "_")}.pdf`);
    if (fs.existsSync(pdfPath)) {
      fs.unlinkSync(pdfPath);
    }

    const fileName = `Appointment_Letter_${employee.name.replace(/\s+/g, "_")}.pdf`;
    const filePath = path.join(__dirname, "public", "letters", fileName);

    if (!fs.existsSync(filePath)) {
      const doc = new PDFDocument();
      const stream = fs.createWriteStream(filePath);
      doc.pipe(stream);

      //Template
      doc.fontSize(12).text(`Ref No: INVICTA/APPT/2025/${id}`, { align: "left" });
      doc.text(`DATE: ${new Date().toLocaleDateString()}`, { align: "right" });
      doc.moveDown(2);

      doc.text(`To,`);
      doc.text(`Mr. ${employee.name},`);
      doc.text(`${employee.address || 'Address'}.`);
      doc.moveDown(2);

      doc.fontSize(14).text(`Appointment Order`, { align: "center", underline: true });
      doc.moveDown();
      doc.fontSize(12).text(`Dear Mr. ${employee.name},`);
      doc.moveDown();

      doc.text(`We are pleased to appoint you as ${employee.designation} with effect from ${new Date(employee.doj).toLocaleDateString()}.`);
      doc.moveDown();

      doc.text(`1. Job Reporting & Duties`);
      doc.moveDown();
      doc.text(`Your reporting & duties shall be based on your assignment which the company will designate from time to time. The Company may re-assign you to any other duties or assignments either within the same division or in any other group organization/company from time to time.`);
      doc.moveDown();

      doc.text(`2. Hours of Work`);
      doc.moveDown();
      doc.text(`All employees shall work as per Company’s standard working hours based on guidelines given from time to time, but not exceeding six days per week and not exceeding weekly work hours defined under local statutes.`);
      doc.moveDown();

      doc.text(`3. Probation & Confirmation`);
      doc.moveDown();
      doc.text(`Your employment is subject to a probationary period of 6 months from the starting date. You will be informed if your employment is confirmed by your direct supervisor/HR before the expiration of the probationary period, provided that you meet the Company’s performance standards during that time. You will not be entitled to paid leaves during the probation period.`);
      doc.moveDown();

      doc.text(`4. Transfers and Re-assignments`);
      doc.moveDown();
      doc.text(`The Company may depute you for any assignments or change your duties, responsibilities or designation from time to time or assign your services to any associate company, division, branch, office, subsidiary or other companies, concerns, organizations, or firms with whom the Company may make any such arrangement or agreement.`);
      doc.moveDown();

      doc.text(`5. Place of Work`);
      doc.moveDown();
      doc.text(`Your initial place of posting will be in Margao. However, you may be posted/transferred to any other place or offices of the Company or its affiliates, as the Company may, from time to time, deem necessary. By such posting, you will be governed by the terms and conditions of service applicable to the new assignment. Further, in the course of your employment, you may be required to undertake such travel as may reasonably be required in connection with the performance of your duties.As part of your work, the Company may request you to undertake business trips to other domestic or international locations from time to time and this letter acceptance will be a deemed confirmation that you shall have no objection to travel in accordance with the requirements of the Company.`);
      doc.moveDown();

      doc.text(`6. Remuneration`);
      doc.moveDown();
      doc.text(`Details of your remuneration are mentioned in the ANNEXURE 1 of this appointment letter and are subject to all statutes applicable under law. You shall be paid an Annual Gross Salary of Rs. ${employee.salary * 12}/-only. The Company shall make deductions and withholdings of tax or otherwise as may be mandated or required under applicable law from the remuneration.. Any tax liability other than withholding taxes arising in respect of the remuneration or income earned by you shall be borne solely by you. You acknowledge and agree that your remuneration is a matter purely between yourself and the Company and you are to keep this information and any changes thereto, strictly confidential. Your remuneration will be periodically reviewed as per the Company’s policies. Your increments and promotions shall be at the discretion of the Company and will be subject to and on the basis of your performance.`);
      doc.moveDown();

      doc.text(`7. Incentives / Commissions`);
      doc.moveDown();
      doc.text(`Depending on the process that you work for, you may be in line to receive performance based incentives. These incentives are given at the sole discretion of the employer/client. The incentive structure will be briefed to you during your induction.. Any changes to the structure will be informed to you one month prior to the changes being made. If the incentives are to be discontinued, you will be informed in writing one month prior to the discontinuation.`);
      doc.moveDown();
      doc.text(`On submitting your resignation, you agree to forfeit any future incentives due after the date of your resignation. You will hold no claims on the company or client towards your incentives once you have requested to resign. The same applies incase the company terminates your employment with or without notice.`);
      doc.moveDown();  

      doc.text(`8. Public Holidays & Annual Leave`);
      doc.moveDown();
      doc.text(`8.1 Public Holidays`);
      doc.moveDown();
      doc.text(`You are entitled to leave with full pay for India public holidays that have been pre-authorised by the Company. This approved list will be declared on the Company’s notice board from time to time.`);
      doc.moveDown();
      doc.text(`8.2 Leave`);
      doc.moveDown();
      doc.text(`Company provides 6 days of casual leave, 9 days sick leave and 15 days privilege leave for the entire calendar year. Only unused privilege leaves can be carried forward to next year while casual leave and sick leave will lapse if not utilized in the year.. If privilege leaves are not availed within three years then, privilege leaves will lapse too. Maximum of 45 privilege leaves can be carried forward.`);
      doc.moveDown();
      doc.text(`An employee can avail casual and sick leaves once probation period is over but privilege leaves can be availed only after 240 days from the date of joining. An employee can take a maximum of 6 privilege leaves at a time. Sandwich leave policy will be applicable. You shall be entitled to holidays and leave in accordance with the Company’s employee policies and the rules and regulations of the Company. The leave schedule for the calendar year based on the process you are working for will be provided to you at the beginning of every calendar year`);
      doc.moveDown();

      doc.text(`9. Termination of Employment (Resignation)`);
      doc.moveDown();
      doc.text(`9.1 Either party may terminate your employment by giving the other party an advance notice in writing of 30 days, which termination shall take effect only upon expiry of the aforesaid notice period, unless otherwise directed by the Company.`);
      doc.moveDown();
      doc.text(`9.2 You will need to serve notice period of one month as per the company’s policy or at the discretion of the business whichever is later. Your leave (including annual leave) cannot be used to offset the notice period in any way unless specially agreed by the Company so as to allow for a smooth and effective transition of responsibilities. In-case of emergency, if any leave taken, it will be considered as unpaid leave and your last working day will be extended depending upon the number of days leaves taken. Any pending incentives will not be paid once you resign. Leaves taken over and above the pro-rated amount will be adjusted in the Full and Final Settlement`);
      doc.moveDown();
      doc.text(`9.3 Your employment may be terminated by the Company immediately and without compensation if you commit, repeat or continue any serious breach of your obligations hereunder or are guilty of conduct tending to bring yourself or any Company in the Group into disrepute or any misconduct in terms of the Company’s rules and regulations.`);
      doc.moveDown();
      doc.text(`9.4 You acknowledge and agree that the notice prescribed herein (or payment in lieu thereof) is reasonable notice of termination and no other notice requirements express or implied shall apply.`);
      doc.moveDown();
      doc.text(`9.5 Before you leave the Company, you may be requested to attend a face-to-face Exit Interview with a HR Department representative and complete such other procedures as may be specified in the rules and regulations of the Company. You are also requested to complete the Exit Formalities and follow through the separation processes and procedures on the last working day with the Company. You may need to sign notarized data confidentiality and non disclosure agreement as a part of full and final settlement.`);
      doc.moveDown();
      doc.text(`9.6 All Company property must be returned to the HR Department including but not limited to office keys, building pass, security card, cabinet keys, corporate/membership cards, laptop/computer, all records and documents, including copies thereof, and any other properties which have been provided to you by the Company.`);
      doc.moveDown();
      doc.text(`9.7 On Cessation of employment of the employee will abide to the following:`);
      doc.moveDown();
      doc.text(`(a) Non –Poaching: Shall not poach any other employee in the event of leaving the company.`);
      doc.moveDown();
      doc.text(`(b) Non-Solicitation: Prohibition against soliciting customers of the employer to oneself or to a new employer following departure from the company.`);
      doc.moveDown();
      doc.text(`(c) Non –Dealing: Prohibition against keeping professional contacts with clients of employer.`);
      doc.moveDown();
      doc.text(`9.8 Any unapproved leaves or absence will be considered LOP (loss of pay) even if leave balance is available. Absence for more than three days without approval from your reporting manager can result in your employment being terminated with immediate effect without paying any due salary which includes incentives and compensation. `);
      doc.moveDown();

      doc.text(`10. Retirement Age`);
      doc.moveDown();
      doc.text(`Your normal retirement age from the Company’s employment will be 58 years in accordance with the Company policy and based on your birthday as specified in your birth certificate, a copy of which should be supplied to the HR Department.`);
      doc.moveDown();

      doc.text(`11. Confidential Information`);
      doc.moveDown();
      doc.text(`11.1 At the time of joining, you will need to sign data confidentiality and non-disclosure agreement. You agree and acknowledge that, you shall from the date hereof perpetually treat as strictly confidential all Confidential Information that comes to your knowledge.Further, you shall not copy, reproduce and/or disclose any of the Confidential Information to any other party without the prior written consent of the Company and shall hold the same in trust for the Company.`);
      doc.moveDown();
      doc.text(`11.2 The term Confidential Information includes but is not limited to (a) information or material proprietary to the Company, including information relating to the Company and in business affairs, including its trade secrets; (b) information of or provided by its customers, clients, vendors, suppliers, consultants or service providers; (c) information designated as confidential, or which information is reasonably known to be confidential; and (d) information created, discovered, developed or made known to the Company from the date hereof or arising out of the performance of your obligations (“Confidential Information”).`);
      doc.moveDown();

      doc.text(`12. Restrictive Covenants`);
      doc.moveDown();
      doc.text(`12.1 For and in consideration of the compensation to be paid by the Company pursuant to the terms hereof, and in recognition of the fact that you shall have access and be privy to Confidential Information and other valuable rights of the Company, on account of your designation, the sufficiency whereof you hereby acknowledge and shall not call into question in future, you covenant and agree that, at any time, during your employment and for a period of one (1) years thereafter (whether as an officer, director, partner, proprietor, investor, shareholder, manager, associate, employee, consultant, representative, adviser, agent or otherwise), you will not and will not permit any related party to, for yourself or jointly with any other person, directly or indirectly, own, conduct, engage, manage, operate, join, control, finance, invest in, bid for, advise (or advise others with respect to) or otherwise participate in, or be connected with, any business, individual, partnership, firm, corporation, limited liability company or other entity in any geography that is in the same or similar business as the Company (“Competing Business”).`);
      doc.moveDown();
      doc.text(`12.2 You further agree that, from the date hereof and for a period of one (1) year after the termination of your employment, for any reason whatsoever, you shall not knowingly, directly or indirectly, by yourself or jointly with another, or for or on behalf of any entity, as principal, agent or otherwise:`);
      doc.moveDown();
      doc.text(`(a) Cause, induce or encourage any actual or prospective client, customer, supplier, or licensor of the Company (including any existing or former customer of the Company and any person that becomes a client or a customer of the Company after the date hereof), or any other person who has a business relationship with the Company, to terminate or change any such actual or prospective relationship in a manner which would be adverse to the Company.`);
      doc.moveDown();
      doc.text(`(b) Circumvent the Company in any manner and deal or attempt to deal directly with any or the aforesaid persons or entities;`);
      doc.moveDown();
      doc.text(`(c) Solicit, entice or induce or in any manner attempt to solicit, entice or induce any individual employed by, acting as a consultant to, or serving as a director or officer of, the Company or any entity that after the date hereof is employed by or provides a service to conduct the business of the Company on the Company’s behalf to leave such position, engagement or service to become employed by or a consultant to any person (other than Company).`);
      doc.moveDown();
      doc.text(`(d) Approach any person, employee, consultant, director or officer of the Company or any prospective client, customer, supplier, or licensor of the Company for any of the aforesaid purposes or authorize the taking of such actions by any person or assist or participate with or provide information to any such person in taking such action.`);
      doc.moveDown();
      doc.text(`12.3 You hereby agree and acknowledge that the above terms are reasonable and necessary to safeguard and protect the Company’s rights and interest. In the event that any court of competent jurisdiction determines that the extent, duration and/or the geographical scope are unreasonable and that the same, to such an extent is unenforceable, it is agreed that the provision shall remain in full force and effect for the greatest extent, duration and geographical extent that would not render it unenforceable. `);
      doc.moveDown();

      doc.text(`13. Intellectual Property`);
      doc.moveDown();
      doc.text(`13.1 You agree that all intellectual property, including without limitation, inventions, improvements, discoveries and copyrights made from the date hereof, either by yourself or jointly with any other person(s), which relate to or are connected or are capable of being used in connection with the Company’s business activities, is and will become the sole property of the Company.`);
      doc.moveDown();
      doc.text(`13.2 You shall disclose fully to the Company such Intellectual Property and any Inventions (as defined below), and at the request and at the expense of the Company, take such steps as may be necessary for the Company to obtain applicable protection for such Intellectual Property and Inventions. You shall, at the expense of the Company (but for no extra consideration), assign absolutely and beneficially all such Intellectual Property (including in connection with the Inventions) to the Company or as it may direct.`);
      doc.moveDown();
      doc.text(`13.3 You hereby further acknowledge that you do not have any right, claim, interest in any Intellectual Property owned or used by the Company.`);
      doc.moveDown();
      doc.text(`13.4 If, before employment with Company, you have created any Inventions that you wish not to be subject to this Agreement, you may list the same out and attach it hereto as ANNEXURE 2. Your failure to accordingly list out the Inventions and attach the same hereto shall constitute a representation by you that you have no such Inventions.`);
      doc.moveDown();
      doc.text(`“Inventions” includes, but is not limited to, the following: All ideas, circuits, schematics, patterns, compilations, devices, databases, technology, algorithms, trade secrets, mask works, concepts,methodologies, customer lists, goodwill, trademarks, service marks, trade names and general intangibles of like nature, and related know-how which result from work performed (by you or anyone else), all discoveries, developments, designs, improvements, inventions, formulae, processes, methods, works of authorship, articles, books, manuals, techniques, computer software or hardware programs, strategies, know-how and data, whether or not patentable or registerable, and all work product, whether created by you either individually or jointly with others, prior to or in the course of your employment.`);
      doc.moveDown();
      doc.text(`13.5 During the course of your employment, if you conceive of any new or advanced methods, inventions, designs or improvements, processes/systems or any other form of intellectual property, in relation to the operation of the Company, all such developments shall be communicated to the Company and will be and remain the sole right/property of the Company and you shall execute documents and do all things necessary to enable the Company to obtain all rights to the same.`);
      doc.moveDown();

      doc.text(`14. Company Policies & Regulations`);
      doc.moveDown();
      doc.text(`You must comply with all directions given by the Company and you must observe all existing rules, regulations, policies, procedures, practices and arrangements pertaining to the management of the Company’s properties, works, business and the conduct of the Company’s employees.`);
      doc.moveDown();

      doc.text(`15. Compliance with Invicta Esolutions Private Limited Policies & Code of Conduct`);
      doc.moveDown();
      doc.text(`You are required to observe all relevant corporate policies and regulations which are now in force, or from time to time, published or laid down by the Company. Situations that have not been envisaged could arise and the Company reserves the right to modify, revoke, suspend, terminate or change in whole or in part, at any time, with or without notice any information in relation to these policies. Compliance with the Invicta Esolutions Private Limited Code of Conduct is a condition for continued employment. You should note that no gifts in cash or in kind may be offered to or accepted from any person in the employment of, or connected with, any of the Company’s employees, clients or the public.`);
      doc.moveDown();

      doc.text(`16. Company’s Rights`);
      doc.moveDown();
      doc.text(`The Company reserves the right to amend, add or delete any of the employment terms, including remuneration, due to change in company policy from time to time. Changes of company policy of this nature will be announced in writing and circulated as internal memoranda or displayed on notice boards.`);
      doc.moveDown();

      doc.text(`17. Other Terms & Conditions of Employment`);
      doc.moveDown();
      doc.text(`You hereby agree:`);
      doc.moveDown();
      doc.text(`1. You will not enter into any outside employment or engage in any private business activities, whether alone or jointly with another, through or on behalf of any person, firm or entity, or through nominees or affiliates, on your own account or as agent for or on behalf of any other person, be directly or indirectly employed, whether as an employee, consultant or any other capacity, without the written consent from the Company. Any contravention of this clause may lead to immediate termination without any compensation.`);
      doc.moveDown();
      doc.text(`2. II.	You are not party to or bound by any employment agreement, non-competition agreement or confidentiality agreement with any person or entity other than the Company.`);
      doc.moveDown();
      doc.text(`3. III.	You have been appointed on the basis of the particulars submitted by you. You shall inform the Company in writing of any changes in such particulars, promptly and in any case within 3 (three) days of such change. If at any time, it emerges, that such particulars were false or incorrect or that any material or relevant information had been suppressed or concealed or exaggerated, your appointment pursuant hereto shall be considered ineffective and your employment will be liable to be terminated by the Company forthwith, without notice or salary in lieu of notice. This shall be without prejudice to the right of the Company to take such action against you as it may be advised. `);
      doc.moveDown();

      doc.text(`18. Governing Law`);
      doc.moveDown();
      doc.text(`This Letter of Employment and the rights, duties and liabilities of the parties hereto shall be construed in accordance with and be governed by the laws of India. Disputes between the Company and the Employee shall first be sought to be resolved amicably in accordance with the rules and regulations of the Company. Any disputes that cannot be resolved through amicable discussions shall be subject to the jurisdiction of courts in Goa.`);
      doc.moveDown();

      doc.text(`19. Miscellaneous`);
      doc.moveDown();
      doc.text(`19.1 Notices: All notices to the Company shall be addressed to its head office address. Notices to the Employee shall be addressed to the address mentioned above. `);
      doc.moveDown();
      doc.text(`19.2 If any provision of this agreement is or becomes illegal or unenforceable, the parties agree to substitute such provision in a manner that leaves the parties in the same or nearly similar position as if such provision were legal or enforceable. The parties agree that in the event any provision of this agreement is determined to be unenforceable by a court due to its scope, such provision shall be modified to permit its enforcement to the maximum extent permitted by applicable law.`);
      doc.moveDown();
      doc.text(`19.3 The provisions of this agreement may be amended, supplemented or waived only by the written agreement of the parties. If you are agreeable to the above, please acknowledge your acceptance of this Letter of Employment, and its terms and conditions, by signing the enclosed duplicate copy and returning it to the HR Department under a PRIVATE & CONFIDENTIAL cover within one working week from the date of this letter. We welcome you as a member of the team and look forward to your contributions to our success. We believe you will find your career both challenging and rewarding.`);
      doc.moveDown();

      doc.text(`With best wishes,`);
      doc.moveDown();
      doc.text(`For Invicta eSolutions Pvt Ltd,`);
      doc.moveDown(2);
      doc.text(`Darshan Goradia`);
      doc.text(`Director`);
      doc.moveDown(2);
      doc.text(`I hereby accept the terms and conditions of the employment mentioned in this order.`);
      doc.moveDown();
      doc.text(`Name of Employee: ${employee.name}`);
      doc.text(`Signature: ____________________`);
      doc.text(`Date: ${new Date().toLocaleDateString()}`);
      doc.moveDown(2);

      doc.fontSize(14).text(`ANNEXURE`, { align: "center"});
      doc.moveDown();
      doc.text(`CTC PER ANNUM: Rs. ${employee.salary * 12}/-`);
      doc.moveDown();
      doc.text(`Salary shall be payable pro-rata at the end of each month after deducting applicable tax and other statutory deductions at source.`);
      doc.text(`Break-up for Fixed Pay`);
      doc.moveDown();
      doc.text(`Fixed Pay as per Employment Agreement`);
      doc.moveDown();
      doc.text(`Salary Structure`,{align:"center"});
      doc.moveDown();
      doc.text(`1. Basic Salary: Rs. ${employee.salary * 0.4}/-`);
      doc.text(`2. House Rent Allowance: Rs. ${employee.salary * 0.2}/-`);
      doc.text(`3. Conveyance Allowance: Rs. ${employee.salary * 0.1}/-`);
      doc.text(`4. Medical Reimbursement: Rs. ${employee.salary * 0.1}/-`);
      doc.text(`5. Special Allowance: Rs. ${employee.salary * 0.1}/-`);
      doc.text(`6. Total Gross Salary: Rs. ${employee.salary * 0.9}/-`);
      doc.text(`7. Statutory Bonus: Rs. ${employee.salary * 0.1}/-`);
      doc.text(`8. Total Net Salary: Rs. ${employee.salary}/-`);
      doc.text(`9. CTC: Rs. ${employee.salary}/-`);

      doc.end();

      await new Promise(resolve => stream.on("finish", resolve));
    }

    const preview = req.query.preview === "true";
    if (preview) {
      res.sendFile(filePath);
    } else {
      res.download(filePath, fileName);
    }

  } catch (err) {
    console.error("PDF generation/view error:", err);
    res.status(500).send("Failed to handle appointment letter");
  }
});

app.get("/profile", isAuthenticated, async (req, res) => {
  const userId = req.session.user.id;

  try {
    const [results] = await connection.query("SELECT name, email, designation FROM users WHERE id = ?", [userId]);

    if (results.length === 0) {
      return res.status(404).send("User not found");
    }

    const userDetails = results[0];
    res.render("profile", { user: req.session.user, userDetails });
  } catch (err) {
    console.error("Error fetching user profile:", err);
    res.status(500).send("Server error");
  }
});

app.get("/change-password", isAuthenticated, async (req, res) => {
  try {
    const userId = req.session.user.id;
    const [results] = await connection.query("SELECT name, email FROM users WHERE id = ?", [userId]);
    if (results.length === 0) return res.status(404).send("User not found");

    res.render("change-password", { userDetails: results[0], error_msg: null, success_msg: null });
  } catch (err) {
    console.error(err);
    res.status(500).send("Server error");
  }
});
app.post("/change-password", isAuthenticated, async (req, res) => {
  const userId = req.session.user.id;
  const { currentPassword, newPassword, confirmPassword } = req.body;

  if (!currentPassword || !newPassword || !confirmPassword) {
    return res.render("change-password", {
      userDetails: req.session.user,
      error_msg: "Please fill in all password fields.",
      success_msg: null
    });
  }

  if (newPassword !== confirmPassword) {
    return res.render("change-password", {
      userDetails: req.session.user,
      error_msg: "New password and confirmation do not match.",
      success_msg: null
    });
  }

  if (!validatePassword(newPassword)) {
    return res.render("change-password", {
      userDetails: req.session.user,
      error_msg: "Password must be at least 8 characters long and include uppercase, lowercase, number, and special character.",
      success_msg: null
    });
  }

  try {
    const [results] = await connection.query("SELECT password FROM users WHERE id = ?", [userId]);
    if (results.length === 0) {
      return res.status(404).send("User not found");
    }

    const user = results[0];
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.render("change-password", {
        userDetails: req.session.user,
        error_msg: "Current password is incorrect.",
        success_msg: null
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await connection.query("UPDATE users SET password = ? WHERE id = ?", [hashedPassword, userId]);

    return res.render("change-password", {
      userDetails: req.session.user,
      error_msg: null,
      success_msg: "Password updated successfully!"
    });
  } catch (err) {
    console.error(err);
    res.status(500).send("Server error");
  }
});


app.get("/department", async (req, res) => {
  try {
    const [results] = await connection.query("SELECT id, name FROM department");
    res.json(results);
  } catch (err) {
    console.error("Error fetching departments:", err);
    res.status(500).json({ message: "Failed to fetch data" });
  }
});

app.get("/designation", async (req, res) => {
  try {
    const [results] = await connection.query("SELECT id, name, department_id FROM designation");
    res.json(results);
  } catch (err) {
    console.error("Error fetching designations:", err);
    res.status(500).json({ message: "Failed to fetch data" });
  }
});

app.get("/report-to", async (req, res) => {
  try {
    const [results] = await connection.query("SELECT id, name FROM employee");
    res.json(results);
  } catch (err) {
    console.error("Error fetching report_to options:", err);
    res.status(500).json({ message: "Failed to fetch data" });
  }
});

app.get("/logout", (req, res) => {
  console.log("Logging out, current session:", req.session);
  req.session.destroy((err) => {
    if (err) {
      console.error("Error destroying session:", err);
      return res.redirect("/dashboard");
    }
    res.clearCookie("connect.sid", { path: "/" });
    console.log("User logged out, session destroyed.");
    res.redirect("/login.html");
  });
});

app.post("/send-otp", async (req, res) => {
  const { email, context } = req.body;

  if (!validateEmail(email)) {
    return res.status(400).json({ message: "Invalid email format!" });
  }

  try {
    const [results] = await connection.query("SELECT * FROM users WHERE email = ?", [email]);

    if (context === "register" && results.length > 0) {
      return res.status(400).json({ message: "Email already exists!" });
    }

    if (context === "reset" && results.length === 0) {
      return res.status(404).json({ message: "Email not found!" });
    }

    const otp = generateOTP();
    const otpExpiry = new Date(Date.now() + 10 * 60 * 1000);

    if (context === "register") {
      await connection.query(
        "INSERT INTO users (email, otp, otp_expiry) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE otp = ?, otp_expiry = ?",
        [email, otp, otpExpiry, otp, otpExpiry]
      );
    } else {
      await connection.query("UPDATE users SET otp = ?, otp_expiry = ? WHERE email = ?", [otp, otpExpiry, email]);
    }
    await sendOTPEmail(email, otp);
    res.status(200).json({ message: "OTP sent to email" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to send OTP" });
  }
});

app.post("/create", async (req, res) => {
  console.log("Create user request body:", req.body);

  const { name, email, password, confirm_password, designation, otp } = req.body;

  if (!name || !email || !password || !confirm_password || !designation || !otp) {
    return res.status(400).json({ message: "All required fields (including OTP) must be provided!" });
  }

  if (password !== confirm_password) {
    return res.status(400).json({ message: "Passwords do not match!" });
  }

  if (!validatePassword(password)) {
    return res.status(400).json({
      message: "Password must be at least 8 characters long and include uppercase, lowercase, numbers, and special characters!",
    });
  }

  if (!validateEmail(email)) {
    return res.status(400).json({ message: "Invalid email format!" });
  }

  if (!validDesignation.includes(designation)) {
    return res.status(400).json({ message: `Invalid designation. Must be one of: ${validDesignation.join(", ")}` });
  }

  try {
    const [results] = await connection.query("SELECT * FROM users WHERE email = ? AND otp = ?", [email, otp]);

    if (results.length === 0) {
      return res.status(400).json({ message: "Invalid OTP!" });
    }

    const user = results[0];
    if (new Date() > new Date(user.otp_expiry)) {
      return res.status(400).json({ message: "OTP has expired!" });
    }

    if (user.email_verified) {
      return res.status(400).json({ message: "Email already verified and registered!" });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const updateQuery =
      "UPDATE users SET name = ?, password = ?, designation = ?, email_verified = ?, otp = NULL, otp_expiry = NULL WHERE email = ?";
    const queryParams = [name, hashedPassword, designation || null, true, email];

    await connection.query(updateQuery, queryParams);

    console.log("User created successfully with verified OTP for email:", email);
    res.status(200).json({ message: "User created successfully" });
  } catch (err) {
    console.error("Database error in /create:", err);
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(400).json({ message: "Email already exists!" });
    }
    return res.status(500).json({ message: `Database error: ${err.message}` });
  }
});

app.post("/login", async (req, res) => {
  const { email, password } = req.body;
  console.log("🔑 Login attempt for:", email);

  try {
    const [results] = await connection.query("SELECT * FROM users WHERE email = ?", [email]);
    if (results.length === 0) {
      console.log("User not found.");
      return res.status(404).json({ message: "User not found" });
    }

    const user = results[0];
    if (!user.email_verified) {
      return res.status(403).json({ message: "Email not verified!" });
    }

    const passwordMatch = await bcrypt.compare(password, user.password);

    if (passwordMatch) {
      req.session.user = user;
      console.log("User logged in, session set:", req.session);
      res.redirect("/dashboard");
    } else {
      console.log("Invalid password");
      return res.status(401).json({ message: "Invalid password" });
    }
  } catch (err) {
    console.error(err);
    res.status(500).send("Server error");
  }
});

app.post("/reset-password", async (req, res) => {
  console.log("Reset password request body:", req.body);

  const { email, otp, password, confirm_password } = req.body;

  if (!email || !otp || !password || !confirm_password) {
    return res.status(400).json({ message: "All required fields (including OTP) must be provided!" });
  }

  if (password !== confirm_password) {
    return res.status(400).json({ message: "Passwords do not match!" });
  }

  if (!validatePassword(password)) {
    return res.status(400).json({
      message: "Password must be at least 8 characters long and include uppercase, lowercase, numbers, and special characters!",
    });
  }

  try {
    const [results] = await connection.query("SELECT * FROM users WHERE email = ? AND otp = ?", [email, otp]);
    if (results.length === 0) {
      return res.status(400).json({ message: "Invalid OTP!" });
    }

    const user = results[0];
    if (new Date() > new Date(user.otp_expiry)) {
      return res.status(400).json({ message: "OTP has expired!" });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);
    console.log(hashedPassword);
    await connection.query("UPDATE users SET password = ?, otp = NULL, otp_expiry = NULL WHERE email = ?", [
      hashedPassword,
      email,
    ]);

    console.log("Password reset successfully for email:", email);
    res.redirect("/login.html?success=true");
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

app.post("/employee", (req, res) => {
  const { name, email, mobile, address, dob, aadhar, pan, doj, salary, department_id, designation_id, report_to_id } = req.body;

  const query = `
    INSERT INTO employee
    (name, email, mobile, address, dob, aadhar, pan, doj, salary, department_id, designation_id, report_to_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  connection.query(query, [
    name, email, mobile, address, dob, aadhar, pan, doj,
    salary, department_id, designation_id, report_to_id ], (err, results) => {
    if (err) {
      console.error('Error inserting data:', err);
      res.status(500).json({ message: 'Failed to add employee' });
    } else {
      res.status(200).json({ message: 'Employee added successfully' });
    }
  });
  console.log("Employee added successfully for name :", name);
  res.redirect("/dashboard");
});

app.post("/employee/update/:id", isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const {name,email,mobile,address,dob,doj,salary,department_id,designation_id,report_to_id} = req.body;

  try {
    await connection.query(`
      UPDATE employee
      SET name = ?, email = ?, mobile = ?, address = ?, dob = ?, doj = ?, salary = ?, department_id = ?, designation_id = ?, report_to_id = ?
      WHERE id = ?`, [name, email, mobile, address, dob, doj, salary, department_id, designation_id, report_to_id || null, id]);

    req.flash("success_msg", "Employee details updated successfully.");
    res.redirect("/employee-list");
  } catch (err) {
    console.error("Update failed:", err);
    req.flash("error_msg", "Failed to update employee.");
    res.redirect("/employee-list");
  }
});

app.post("/add-department", async (req, res) => {
  const { name } = req.body;
  try {
    await connection.query("INSERT INTO department (name) VALUES (?)", [name]);
    res.redirect("/settings");
  } catch (err) {
    console.error("Error adding department:", err);
    res.status(500).send("Error adding department");
  }
});

app.post("/add-designation", async (req, res) => {
  const { name, department_id } = req.body;
  try {
    await connection.query("INSERT INTO designation (name, department_id) VALUES (?, ?)", [name, department_id]);
    res.redirect("/settings");
  } catch (err) {
    console.error("Error adding designation:", err);
    res.status(500).send("Error adding designation");
  }
});

app.listen(process.env.PORT || 3008, (error) => {
  if (error) {
    console.error(" Server startup error:", error);
    throw error;
  }
  console.log(`Server running on port ${process.env.PORT || 3008}`);
});