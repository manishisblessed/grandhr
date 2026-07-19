import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const TEMPLATES = [
  {
    name: 'Standard Offer Letter',
    type: 'OFFER_LETTER',
    description: 'A modern, friendly offer letter ready to personalise.',
    emailSubject: 'Your offer from {{company.name}}',
    emailIntro: 'We are delighted to share your offer of employment.',
    htmlBody: `
      <h1>Offer of Employment</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>Dear {{employee.fullName}},</p>
      <p>It is our pleasure to offer you the position of <strong>{{employee.designation}}</strong> at <strong>{{company.name}}</strong>.</p>
      <p>Your annual CTC will be <strong>{{employee.salary}}</strong>, and your tentative joining date is <strong>{{employee.joiningDate}}</strong>.</p>
      <p>We are excited to have you on the team and look forward to a fruitful association.</p>
      <br/>
      <p>Warm regards,<br/>HR Team<br/>{{company.name}}</p>
    `,
  },
  {
    name: 'Appointment Letter (Permanent)',
    type: 'APPOINTMENT_LETTER',
    description: 'Confirms the candidate\u2019s appointment after offer acceptance.',
    emailSubject: 'Your appointment letter from {{company.name}}',
    emailIntro: 'Welcome aboard! Please find your appointment letter below.',
    htmlBody: `
      <h1>Letter of Appointment</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>Dear {{employee.fullName}},</p>
      <p>With reference to your acceptance of our offer, we are pleased to confirm your appointment as <strong>{{employee.designation}}</strong> in the <strong>{{employee.department}}</strong> department.</p>
      <p>Your appointment is effective from <strong>{{employee.joiningDate}}</strong>. Your CTC will be <strong>{{employee.salary}}</strong> per annum.</p>
      <p>You will be governed by the policies and procedures of {{company.name}} as amended from time to time.</p>
      <br/>
      <p>For {{company.name}},<br/>HR Team</p>
    `,
  },
  {
    name: 'Salary Increment Letter',
    type: 'INCREMENT_LETTER',
    description: 'Communicates a salary revision to the employee.',
    emailSubject: 'Salary revision \u2014 effective {{date.today}}',
    emailIntro: 'Congratulations on your hard work \u2014 here is your revision letter.',
    htmlBody: `
      <h1>Salary Revision</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>Dear {{employee.fullName}},</p>
      <p>In recognition of your contribution as <strong>{{employee.designation}}</strong>, we are pleased to revise your annual CTC to <strong>{{employee.salary}}</strong>, effective {{date.today}}.</p>
      <p>We thank you for your commitment and look forward to your continued contributions.</p>
      <br/>
      <p>For {{company.name}},<br/>HR Team</p>
    `,
  },
  {
    name: 'Warning Letter',
    type: 'WARNING_LETTER',
    description: 'A formal written warning template.',
    emailSubject: 'Formal notice from HR',
    emailIntro: 'Please review the formal notice attached below.',
    htmlBody: `
      <h1>Formal Warning</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>Dear {{employee.fullName}} ({{employee.employeeId}}),</p>
      <p>This letter serves as a formal warning concerning your conduct/performance. Please treat this letter as a serious advisory and rectify the same with immediate effect.</p>
      <p>Failure to comply may invite further disciplinary action as per company policy.</p>
      <br/>
      <p>For {{company.name}},<br/>HR Team</p>
    `,
  },
  {
    name: 'Experience Letter',
    type: 'EXPERIENCE_LETTER',
    description: 'Issued upon employee separation.',
    emailSubject: 'Your experience letter from {{company.name}}',
    emailIntro: 'Best wishes for your future. Please find your experience letter below.',
    htmlBody: `
      <h1>Experience Letter</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>This is to certify that <strong>{{employee.fullName}}</strong> ({{employee.employeeId}}) was employed with <strong>{{company.name}}</strong> as <strong>{{employee.designation}}</strong> in the <strong>{{employee.department}}</strong> department.</p>
      <p>During the tenure with us, the employee was found to be diligent, dependable and result-oriented.</p>
      <p>We wish them success in all future endeavours.</p>
      <br/>
      <p>For {{company.name}},<br/>HR Team</p>
    `,
  },
  {
    name: 'Relieving Letter',
    type: 'RELIEVING_LETTER',
    description: 'Sent on the last working day.',
    emailSubject: 'Your relieving letter from {{company.name}}',
    emailIntro: 'Please find your relieving letter below. All the best!',
    htmlBody: `
      <h1>Relieving Letter</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>Dear {{employee.fullName}},</p>
      <p>With reference to your resignation, we confirm that you have been relieved from your duties as <strong>{{employee.designation}}</strong> with effect from {{date.today}}.</p>
      <p>We thank you for your contributions and wish you success in your next chapter.</p>
      <br/>
      <p>For {{company.name}},<br/>HR Team</p>
    `,
  },
  {
    name: 'Joining Form',
    type: 'JOINING_FORM',
    description: 'Collected on the employee\u2019s first day to capture joining details.',
    emailSubject: 'Welcome to {{company.name}} \u2014 your joining form',
    emailIntro: 'Welcome aboard! Please review and complete your joining form.',
    htmlBody: `
      <h1>Employee Joining Form</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <table style="width:100%;border-collapse:collapse">
        <tr><td><strong>Full Name</strong></td><td>{{employee.fullName}}</td></tr>
        <tr><td><strong>Employee ID</strong></td><td>{{employee.employeeId}}</td></tr>
        <tr><td><strong>Designation</strong></td><td>{{employee.designation}}</td></tr>
        <tr><td><strong>Department</strong></td><td>{{employee.department}}</td></tr>
        <tr><td><strong>Date of Joining</strong></td><td>{{employee.joiningDate}}</td></tr>
      </table>
      <p>I confirm that the information provided above is accurate to the best of my knowledge.</p>
      <p>Signature: ____________________ &nbsp;&nbsp; Date: {{date.today}}</p>
    `,
  },
  {
    name: 'Zero Tolerance Policy (ZTL)',
    type: 'ZERO_TOLERANCE',
    description: 'Acknowledgement of the company zero-tolerance policy.',
    emailSubject: 'Zero Tolerance Policy \u2014 acknowledgement required',
    emailIntro: 'Please read and acknowledge the zero-tolerance policy below.',
    htmlBody: `
      <h1>Zero Tolerance Policy</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>Dear {{employee.fullName}},</p>
      <p><strong>{{company.name}}</strong> maintains a strict zero-tolerance stance towards harassment, discrimination, substance abuse, workplace violence, bribery and any conduct that violates the law or our code of conduct.</p>
      <p>Any breach will result in immediate disciplinary action, up to and including termination, and may be reported to the appropriate authorities.</p>
      <p>By signing below, I acknowledge that I have read, understood and agree to abide by this policy.</p>
      <p>Signature: ____________________ &nbsp;&nbsp; Employee ID: {{employee.employeeId}}</p>
    `,
  },
  {
    name: 'Company Handbook Acknowledgement',
    type: 'COMPANY_HANDBOOK',
    description: 'Confirms the employee has received and read the company handbook.',
    emailSubject: 'Company Handbook \u2014 {{company.name}}',
    emailIntro: 'Please review the company handbook and acknowledge receipt.',
    htmlBody: `
      <h1>Company Handbook Acknowledgement</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>Dear {{employee.fullName}},</p>
      <p>This acknowledges that you have received the {{company.name}} Employee Handbook, which outlines the company\u2019s policies, code of conduct, leave rules, working hours and statutory entitlements applicable in your jurisdiction.</p>
      <p>You are expected to familiarise yourself with its contents. The handbook may be updated from time to time and supersedes any prior verbal or written understanding.</p>
      <p>By signing below, I acknowledge receipt and understanding of the handbook.</p>
      <p>Signature: ____________________ &nbsp;&nbsp; Employee ID: {{employee.employeeId}}</p>
    `,
  },
  {
    name: 'Termination Letter',
    type: 'TERMINATION_LETTER',
    description: 'Formal notice of termination of employment.',
    emailSubject: 'Notice of termination \u2014 {{company.name}}',
    emailIntro: 'Please find the formal notice below.',
    htmlBody: `
      <h1>Termination of Employment</h1>
      <p><strong>Date:</strong> {{date.today}}</p>
      <p>Dear {{employee.fullName}} ({{employee.employeeId}}),</p>
      <p>This letter serves as formal notice that your employment with <strong>{{company.name}}</strong> as <strong>{{employee.designation}}</strong> will be terminated with effect from {{date.today}}, in accordance with the terms of your appointment and applicable law.</p>
      <p>You are requested to complete all exit formalities and hand over company property. Your full and final settlement will be processed as per policy.</p>
      <br/>
      <p>For {{company.name}},<br/>HR Team</p>
    `,
  },
  {
    name: 'Salary Slip',
    type: 'SALARY_SLIP',
    description: 'Monthly payslip template populated from payroll.',
    emailSubject: 'Your salary slip for {{payroll.period}}',
    emailIntro: 'Please find your salary slip for the month below.',
    htmlBody: `
      <h1>Salary Slip \u2014 {{payroll.period}}</h1>
      <p><strong>{{company.name}}</strong></p>
      <table style="width:100%;border-collapse:collapse">
        <tr><td><strong>Employee</strong></td><td>{{employee.fullName}} ({{employee.employeeId}})</td></tr>
        <tr><td><strong>Designation</strong></td><td>{{employee.designation}}</td></tr>
        <tr><td><strong>Days Paid</strong></td><td>{{payroll.attendanceDays}}</td></tr>
      </table>
      <h3>Earnings</h3>
      <table style="width:100%;border-collapse:collapse">
        <tr><td>Basic + Allowances</td><td style="text-align:right">{{payroll.baseSalary}}</td></tr>
      </table>
      <h3>Deductions</h3>
      <table style="width:100%;border-collapse:collapse">
        <tr><td>PF</td><td style="text-align:right">{{payroll.pf}}</td></tr>
        <tr><td>ESI</td><td style="text-align:right">{{payroll.esi}}</td></tr>
        <tr><td>Professional Tax</td><td style="text-align:right">{{payroll.pt}}</td></tr>
        <tr><td>TDS</td><td style="text-align:right">{{payroll.tds}}</td></tr>
      </table>
      <h2>Net Pay: {{payroll.netSalary}}</h2>
      <p style="font-size:12px;color:#666">This is a system-generated salary slip and does not require a signature.</p>
    `,
  },
];

async function main() {
  for (const t of TEMPLATES) {
    const exists = await prisma.documentTemplate.findFirst({
      where: { name: t.name, source: 'BUILT_IN', companyId: null },
    });
    if (exists) {
      console.log(`Skipped (exists): ${t.name}`);
      continue;
    }
    const tags = Array.from(new Set(Array.from(t.htmlBody.matchAll(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g)).map((m) => m[1])));
    await prisma.documentTemplate.create({
      data: {
        name: t.name,
        type: t.type,
        description: t.description,
        htmlBody: t.htmlBody.trim(),
        emailSubject: t.emailSubject,
        emailIntro: t.emailIntro,
        source: 'BUILT_IN',
        isDefault: true,
        mergeTags: tags,
      },
    });
    console.log(`Seeded: ${t.name}`);
  }
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
