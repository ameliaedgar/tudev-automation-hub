import { computeEventGuardrails, computeStarsProgress, shiftIsoDate } from "./guardrails";
import type {
  AdvisorPaperworkItem,
  BookingStatus,
  ClubEvent,
  EventComplexity,
  EventType,
  HangoutRoomStatus,
  OfficerMeeting,
  OpsSnapshot,
  PaperworkStatus,
  RoomStatus,
  RosterMember,
  StarsItem,
  StarsStatus,
  WeeklyHangout,
} from "./types";

export const MASTER_SHEET_ID =
  process.env.MASTER_SHEET_ID || "YOUR_MASTER_SHEET_ID";
export const MASTER_CALENDAR_ID = process.env.MASTER_CALENDAR_ID || "tudev-ops@example.com";
export const OPS_DOC_URL =
  process.env.OPS_DOC_URL ||
  "https://docs.google.com/document/d/YOUR_OPS_TEMPLATES_DOC_ID/edit";
export const WORKSHOP_PLANNING_DOC_ID =
  process.env.WORKSHOP_PLANNING_DOC_ID || "YOUR_WORKSHOP_PLANNING_DOC_ID";
export const WORKSHOP_PLANNING_DOC_URL = `https://docs.google.com/document/d/${WORKSHOP_PLANNING_DOC_ID}/edit`;

interface SeedEvent {
  rowNumber: number;
  id: string;
  title: string;
  type: EventType;
  complexity: EventComplexity;
  date: string;
  startTime: string;
  endTime: string;
  leadPresenter: string;
  status: BookingStatus;
  refNumber: string;
  preferredRoom: string;
  confirmedRoom: string;
  headcount: number;
  avNeeds: string;
  announcementStatus: "Not Drafted" | "Draft Pending Approval" | "Approved & Posted" | "N/A";
  notes: string;
}

const seedEvents: SeedEvent[] = [
  {
    rowNumber: 2,
    id: "EVT-01",
    title: "Spring 2027 Kickoff & Workshop #1 [Tentative Slot]",
    type: "Workshop",
    complexity: "Simple",
    date: "2027-01-20",
    startTime: "5:00 PM",
    endTime: "6:30 PM",
    leadPresenter: "Alex Rivera (President)",
    status: "Not Started",
    refNumber: "",
    preferredRoom: "SERC Classroom/Lab",
    confirmedRoom: "",
    headcount: 40,
    avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: "Week 2 kickoff — T-14 prep falls on Jan 6 before classes start Jan 11",
  },
  {
    rowNumber: 3,
    id: "EVT-02",
    title: "Biweekly Workshop #2 [Tentative Slot]",
    type: "Workshop",
    complexity: "Simple",
    date: "2027-02-03",
    startTime: "5:00 PM",
    endTime: "6:30 PM",
    leadPresenter: "Alex Rivera (President)",
    status: "Not Started",
    refNumber: "",
    preferredRoom: "SERC Classroom/Lab",
    confirmedRoom: "",
    headcount: 35,
    avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: "Week 4 biweekly workshop",
  },
  {
    rowNumber: 4,
    id: "EVT-03",
    title: "Biweekly Workshop #3 [Tentative Slot]",
    type: "Workshop",
    complexity: "Simple",
    date: "2027-02-17",
    startTime: "5:00 PM",
    endTime: "6:30 PM",
    leadPresenter: "Alex Rivera (President)",
    status: "Not Started",
    refNumber: "",
    preferredRoom: "SERC Classroom/Lab",
    confirmedRoom: "",
    headcount: 35,
    avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: "Week 6 biweekly workshop (Midterm ratings begin Feb 15)",
  },
  {
    rowNumber: 5,
    id: "EVT-04",
    title: "Biweekly Workshop #4 (Post-Break) [Tentative Slot]",
    type: "Workshop",
    complexity: "Simple",
    date: "2027-03-10",
    startTime: "5:00 PM",
    endTime: "6:30 PM",
    leadPresenter: "Alex Rivera (President)",
    status: "Not Started",
    refNumber: "",
    preferredRoom: "SERC Classroom/Lab",
    confirmedRoom: "",
    headcount: 35,
    avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: "Week 9 — Submit 25Live BEFORE Spring Break (Mar 1–7)!",
  },
  {
    rowNumber: 6,
    id: "EVT-05",
    title: "Biweekly Workshop #5 [Tentative Slot]",
    type: "Workshop",
    complexity: "Simple",
    date: "2027-03-24",
    startTime: "5:00 PM",
    endTime: "6:30 PM",
    leadPresenter: "Alex Rivera (President)",
    status: "Not Started",
    refNumber: "",
    preferredRoom: "SERC Classroom/Lab",
    confirmedRoom: "",
    headcount: 35,
    avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: "Week 11 biweekly workshop",
  },
  {
    rowNumber: 7,
    id: "EVT-06",
    title: "Spring Club Collab Event (e.g., ACM-W) [Placeholder]",
    type: "Club Collab",
    complexity: "Complex (Food/Large)",
    date: "2027-04-02",
    startTime: "5:00 PM",
    endTime: "7:00 PM",
    leadPresenter: "TUDev + Partner Club",
    status: "Not Started",
    refNumber: "",
    preferredRoom: "SERC Lobby / Large Classroom",
    confirmedRoom: "",
    headcount: 60,
    avNeeds: "Projector/HDMI, Mic, Tables/Catering, 30m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: "Complex event: T-28 planning window & T-15 business day logistics",
  },
  {
    rowNumber: 8,
    id: "EVT-07",
    title: "Biweekly Workshop #6 [Tentative Slot]",
    type: "Workshop",
    complexity: "Simple",
    date: "2027-04-07",
    startTime: "5:00 PM",
    endTime: "6:30 PM",
    leadPresenter: "Alex Rivera (President)",
    status: "Not Started",
    refNumber: "",
    preferredRoom: "SERC Classroom/Lab",
    confirmedRoom: "",
    headcount: 30,
    avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: "Week 13 biweekly workshop",
  },
  {
    rowNumber: 9,
    id: "EVT-08",
    title: "Biweekly Workshop #7 — End-of-Semester Showcase [Tentative Slot]",
    type: "Workshop",
    complexity: "Simple",
    date: "2027-04-21",
    startTime: "5:00 PM",
    endTime: "6:30 PM",
    leadPresenter: "Alex Rivera (President)",
    status: "Not Started",
    refNumber: "",
    preferredRoom: "SERC Classroom/Lab",
    confirmedRoom: "",
    headcount: 40,
    avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: "Week 15 final workshop (Classes end Mon Apr 26)",
  },
];

const seedMeetings: OfficerMeeting[] = [
  {
    rowNumber: 2,
    id: "OFF-01",
    title: "Pre-Semester Officer Kickoff [Tentative Slot]",
    date: "2027-01-13",
    startTime: "5:00 PM",
    endTime: "6:00 PM",
    studyRoomReminderDate: shiftIsoDate("2027-01-13", -3),
    location: "Charles Library / SERC Study Room",
    roomStatus: "Not Booked",
    agendaFocus: "Lock Spring workshop days/times, confirm officer roles, assign STARS events",
    notesLink: OPS_DOC_URL,
  },
  {
    rowNumber: 3,
    id: "OFF-02",
    title: "Officer Sync #2 [Tentative Slot]",
    date: "2027-01-27",
    startTime: "5:00 PM",
    endTime: "6:00 PM",
    studyRoomReminderDate: shiftIsoDate("2027-01-27", -3),
    location: "Charles Library / SERC Study Room",
    roomStatus: "Not Booked",
    agendaFocus: "Workshop #1 retro, Workshop #2 25Live check, Suitable sign-up review",
    notesLink: OPS_DOC_URL,
  },
  {
    rowNumber: 4,
    id: "OFF-03",
    title: "Officer Sync #3 [Tentative Slot]",
    date: "2027-02-10",
    startTime: "5:00 PM",
    endTime: "6:00 PM",
    studyRoomReminderDate: shiftIsoDate("2027-02-10", -3),
    location: "Charles Library / SERC Study Room",
    roomStatus: "Not Booked",
    agendaFocus: "Workshop #3 prep, mid-semester Suitable 3-absence audit, STARS check",
    notesLink: OPS_DOC_URL,
  },
  {
    rowNumber: 5,
    id: "OFF-04",
    title: "Officer Sync #4 (Pre-Spring Break) [Tentative Slot]",
    date: "2027-02-24",
    startTime: "5:00 PM",
    endTime: "6:00 PM",
    studyRoomReminderDate: shiftIsoDate("2027-02-24", -3),
    location: "Charles Library / SERC Study Room",
    roomStatus: "Not Booked",
    agendaFocus: "Confirm Mar 10 Workshop #4 25Live BEFORE Spring Break; Collab planning",
    notesLink: OPS_DOC_URL,
  },
  {
    rowNumber: 6,
    id: "OFF-05",
    title: "Officer Sync #5 [Tentative Slot]",
    date: "2027-03-17",
    startTime: "5:00 PM",
    endTime: "6:00 PM",
    studyRoomReminderDate: shiftIsoDate("2027-03-17", -3),
    location: "Charles Library / SERC Study Room",
    roomStatus: "Not Booked",
    agendaFocus: "Apr 2 Collab logistics (T-15 business days), Workshop #5 prep, STARS audit",
    notesLink: OPS_DOC_URL,
  },
  {
    rowNumber: 7,
    id: "OFF-06",
    title: "Officer Sync #6 (Elections Prep) [Tentative Slot]",
    date: "2027-03-31",
    startTime: "5:00 PM",
    endTime: "6:00 PM",
    studyRoomReminderDate: shiftIsoDate("2027-03-31", -3),
    location: "Charles Library / SERC Study Room",
    roomStatus: "Not Booked",
    agendaFocus: "Owl Connect Spring officer elections timeline, nominations, Showcase planning",
    notesLink: OPS_DOC_URL,
  },
  {
    rowNumber: 8,
    id: "OFF-07",
    title: "Officer Sync #7 (Year-End Closeout) [Tentative Slot]",
    date: "2027-04-14",
    startTime: "5:00 PM",
    endTime: "6:00 PM",
    studyRoomReminderDate: shiftIsoDate("2027-04-14", -3),
    location: "Charles Library / SERC Study Room",
    roomStatus: "Not Booked",
    agendaFocus: "Officer transition handoff, AHFCU receipts closeout, re-registration checklist",
    notesLink: OPS_DOC_URL,
  },
];

const seedStars: StarsItem[] = [
  {
    rowNumber: 2,
    id: "STR-01",
    name: "Spring Student Org Leader Orientation / Mandatory Training",
    category: "Org Requirement",
    date: "2027-01-22",
    timeLocation: "TBD (SLAE / Owl Connect)",
    points: 100,
    assignedOfficer: "TBD — Assign Officer",
    backupOfficer: "Alex Rivera",
    status: "Unassigned",
    notes: "Check Owl Connect STARS calendar in Jan",
  },
  {
    rowNumber: 3,
    id: "STR-02",
    name: "TSG Allocations & Club Finance Workshop",
    category: "Policies & Finance",
    date: "2027-02-05",
    timeLocation: "TBD (Student Center)",
    points: 100,
    assignedOfficer: "TBD — Treasurer",
    backupOfficer: "TBD — VP",
    status: "Unassigned",
    notes: "Required for TSG funding eligibility",
  },
  {
    rowNumber: 4,
    id: "STR-03",
    name: "25Live & Campus Event Planning Training",
    category: "Event Planning",
    date: "2027-02-12",
    timeLocation: "TBD (Student Center)",
    points: 100,
    assignedOfficer: "TBD — VP",
    backupOfficer: "Alex Rivera",
    status: "Unassigned",
    notes: "Verify 25Live requester access for backup officer",
  },
  {
    rowNumber: 5,
    id: "STR-04",
    name: "STARS Leadership Competency Workshop #1",
    category: "Leadership",
    date: "2027-02-26",
    timeLocation: "TBD (SLAE)",
    points: 100,
    assignedOfficer: "TBD — Assign Officer",
    backupOfficer: "TBD",
    status: "Unassigned",
    notes: "Rotational officer coverage — President focuses on workshops",
  },
  {
    rowNumber: 6,
    id: "STR-05",
    name: "Campus Collaboration / Co-Sponsored Event Credit (e.g., ACM-W)",
    category: "Collaboration",
    date: "2027-04-02",
    timeLocation: "SERC / Campus",
    points: 150,
    assignedOfficer: "All Officers",
    backupOfficer: "Alex Rivera",
    status: "Unassigned",
    notes: "Log co-sponsored attendance in Owl Connect",
  },
  {
    rowNumber: 7,
    id: "STR-06",
    name: "STARS Leadership Competency Workshop #2",
    category: "Leadership",
    date: "2027-03-26",
    timeLocation: "TBD (SLAE)",
    points: 100,
    assignedOfficer: "TBD — Assign Officer",
    backupOfficer: "TBD",
    status: "Unassigned",
    notes: "Pushes club toward Level 3 (451-700) / Level 4 (701-1000)",
  },
  {
    rowNumber: 8,
    id: "STR-07",
    name: "Annual Re-Registration & STARS Year-End Submission",
    category: "Org Requirement",
    date: "2027-04-16",
    timeLocation: "Owl Connect",
    points: 100,
    assignedOfficer: "Alex Rivera + VP",
    backupOfficer: "TBD — Treasurer",
    status: "Unassigned",
    notes: "Confirm all points logged before semester close",
  },
];

const seedPaperwork: AdvisorPaperworkItem[] = [
  {
    rowNumber: 2,
    id: "OPS-01",
    title: "Spring 2027 Workshop #1 25Live Submission & Roster Verification",
    category: "Compliance / Owl Connect",
    dueDate: "2027-01-06",
    prepDate: "2026-12-30",
    owner: "Alex Rivera",
    draftApprovalRequired: false,
    status: "Not Started",
    notes: "Confirm active officers & submit Jan 20 room request before T-10 cutoff (Jan 10)",
  },
  {
    rowNumber: 3,
    id: "OPS-02",
    title: "January Advisor Check-In — Prof. Jordan Ellis (Office Hours)",
    category: "Advisor Office Hours",
    dueDate: "2027-01-15",
    prepDate: "2027-01-08",
    owner: "Alex Rivera",
    draftApprovalRequired: true,
    status: "Not Started",
    notes: "Draft office hours email for President approval before sending (tuf00001@temple.edu / SERC 325)",
  },
  {
    rowNumber: 4,
    id: "OPS-03",
    title: "Lock Spring 2027 STARS Calendar & Assign Officer Coverage",
    category: "STARS / Leadership",
    dueDate: "2027-01-15",
    prepDate: "2027-01-08",
    owner: "VP + Officers",
    draftApprovalRequired: false,
    status: "Not Started",
    notes: "Pull SLAE Spring STARS schedule from Owl Connect and assign non-President officers",
  },
  {
    rowNumber: 5,
    id: "OPS-04",
    title: "February Advisor Check-In — Prof. Jordan Ellis (Office Hours)",
    category: "Advisor Office Hours",
    dueDate: "2027-02-12",
    prepDate: "2027-02-05",
    owner: "Alex Rivera",
    draftApprovalRequired: true,
    status: "Not Started",
    notes: "Review Spring workshop attendance, upcoming collab, and any advisor signatures needed",
  },
  {
    rowNumber: 6,
    id: "OPS-05",
    title: "Mid-Semester Suitable Roster Sync & 3-Absence Activity Audit",
    category: "Membership / Suitable",
    dueDate: "2027-02-12",
    prepDate: "2027-02-05",
    owner: "Officers (Track D)",
    draftApprovalRequired: false,
    status: "Not Started",
    notes: "Constitution Art. III: inactive after 3 consecutive missed weekly meetings",
  },
  {
    rowNumber: 7,
    id: "OPS-06",
    title: "AHFCU Mid-Semester Budget & Receipts Check",
    category: "Finance / AHFCU",
    dueDate: "2027-02-26",
    prepDate: "2027-02-19",
    owner: "Treasurer + Pres + VP",
    draftApprovalRequired: false,
    status: "Not Started",
    notes: "Disbursements need Pres+VP+Treas; expenses >$75 need Pres+VP; keep original itemized receipts",
  },
  {
    rowNumber: 8,
    id: "OPS-07",
    title: "March Advisor Check-In — Prof. Jordan Ellis (Office Hours)",
    category: "Advisor Office Hours",
    dueDate: "2027-03-19",
    prepDate: "2027-03-12",
    owner: "Alex Rivera",
    draftApprovalRequired: true,
    status: "Not Started",
    notes: "Confirm Owl Connect election logistics and re-registration advisor sign-off timing",
  },
  {
    rowNumber: 9,
    id: "OPS-08",
    title: "Open Spring 2027 Officer Election Nominations (Owl Connect)",
    category: "Elections",
    dueDate: "2027-03-26",
    prepDate: "2027-03-19",
    owner: "Alex Rivera + VP",
    draftApprovalRequired: true,
    status: "Not Started",
    notes: "Constitution Art. VI: elections held end of semester via Owl Connect popular vote",
  },
  {
    rowNumber: 10,
    id: "OPS-09",
    title: "STARS Point Audit & Final Officer Coverage Push",
    category: "STARS / Leadership",
    dueDate: "2027-04-09",
    prepDate: "2027-04-02",
    owner: "VP + Officers",
    draftApprovalRequired: false,
    status: "Not Started",
    notes: "Verify Owl Connect points against Level 3 (451+) / Level 4 (701+) targets",
  },
  {
    rowNumber: 11,
    id: "OPS-10",
    title: "April Advisor Check-In & Re-Registration Sign-Off — Prof. Jordan Ellis",
    category: "Advisor Office Hours",
    dueDate: "2027-04-16",
    prepDate: "2027-04-09",
    owner: "Alex Rivera",
    draftApprovalRequired: true,
    status: "Not Started",
    notes: "Obtain faculty advisor approval/signatures for 2027–2028 org continuity",
  },
  {
    rowNumber: 12,
    id: "OPS-11",
    title: "Owl Connect Officer Elections Close & AHFCU Closeout",
    category: "Elections / Finance",
    dueDate: "2027-04-16",
    prepDate: "2027-04-09",
    owner: "Alex Rivera + Treasurer",
    draftApprovalRequired: true,
    status: "Not Started",
    notes: "Certify election results, reconcile all AHFCU reimbursements/receipts",
  },
  {
    rowNumber: 13,
    id: "OPS-12",
    title: "Annual Org Re-Registration & Officer Transition Handoff",
    category: "Compliance / Owl Connect",
    dueDate: "2027-04-23",
    prepDate: "2027-04-16",
    owner: "All Officers",
    draftApprovalRequired: false,
    status: "Not Started",
    notes: "Run HANDOFF.md: update Roster_Defaults, transfer GitHub Org & tudev-ops@example.com 2FA",
  },
];

const seedRoster: RosterMember[] = [
  {
    name: "Alex Rivera",
    role: "President (Point of Contact)",
    email: "tua00001@temple.edu",
    rosterStatus: "Confirmed",
    notes: "Focuses on building & presenting workshops; approves all external comms",
  },
  {
    name: "Prof. Jordan Ellis",
    role: "CIS Faculty Advisor",
    email: "tuf00001@temple.edu",
    rosterStatus: "Confirmed",
    notes: "CIS Faculty Advisor (SERC 325; alias faculty.advisor@temple.edu); signs paperwork & advises",
  },
  {
    name: "Morgan Chen",
    role: "Vice President",
    email: "tua00002@temple.edu",
    rosterStatus: "From Suitable Export — Confirm",
    notes: "Confirm Spring 2027 role before sending calendar invites or STARS assignments",
  },
  {
    name: "Taylor Brooks",
    role: "Officer (Verify Title/Treasurer)",
    email: "tua00003@temple.edu",
    rosterStatus: "From Suitable Export — Confirm",
    notes: "Confirm Spring 2027 role & Treasurer status before sending invites",
  },
];

const seedHangouts: WeeklyHangout[] = [
  {
    rowNumber: 2,
    id: "HNG-01",
    title: "Week 1 Welcome Back Hangout [Tentative]",
    date: "2027-01-15",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-01-15", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Meet officers, chill coding, setup laptops & git",
  },
  {
    rowNumber: 3,
    id: "HNG-02",
    title: "Week 2 Informal Coding Hangout [Tentative]",
    date: "2027-01-22",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-01-22", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Workshop #1 follow-up, homework & side projects",
  },
  {
    rowNumber: 4,
    id: "HNG-03",
    title: "Week 3 Open Study & Project Jam [Tentative]",
    date: "2027-01-29",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-01-29", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Casual coworking, LeetCode / resume chat",
  },
  {
    rowNumber: 5,
    id: "HNG-04",
    title: "Week 4 Informal Coding Hangout [Tentative]",
    date: "2027-02-05",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-02-05", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Workshop #2 follow-up, debugging & hangouts",
  },
  {
    rowNumber: 6,
    id: "HNG-05",
    title: "Week 5 Midterm Study & Code Session [Tentative]",
    date: "2027-02-12",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-02-12", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "CIS midterm prep + quiet/casual coding",
  },
  {
    rowNumber: 7,
    id: "HNG-06",
    title: "Week 6 Informal Coding Hangout [Tentative]",
    date: "2027-02-19",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-02-19", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Workshop #3 follow-up, side projects & coffee",
  },
  {
    rowNumber: 8,
    id: "HNG-07",
    title: "Week 7 Pre-Spring Break Chill Hangout [Tentative]",
    date: "2027-02-26",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-02-26", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Lightning demos, games & casual coding",
  },
  {
    rowNumber: 9,
    id: "HNG-08",
    title: "Week 9 Welcome Back From Break Hangout [Tentative]",
    date: "2027-03-12",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-03-12", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Workshop #4 follow-up & project catch-up",
  },
  {
    rowNumber: 10,
    id: "HNG-09",
    title: "Week 10 Informal Coding Hangout [Tentative]",
    date: "2027-03-19",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-03-19", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Open coding, portfolio tweaks & internships",
  },
  {
    rowNumber: 11,
    id: "HNG-10",
    title: "Week 11 Informal Coding Hangout [Tentative]",
    date: "2027-03-26",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-03-26", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Workshop #5 follow-up & collab prep",
  },
  {
    rowNumber: 12,
    id: "HNG-11",
    title: "Week 12 Collab Wrap-Up & Chill Hangout [Tentative]",
    date: "2027-04-02",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-04-02", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Casual hangout, project pairing & coding",
  },
  {
    rowNumber: 13,
    id: "HNG-12",
    title: "Week 13 Informal Coding Hangout [Tentative]",
    date: "2027-04-09",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-04-09", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Workshop #6 follow-up & showcase planning",
  },
  {
    rowNumber: 14,
    id: "HNG-13",
    title: "Week 14 Showcase Project Build Jam [Tentative]",
    date: "2027-04-16",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-04-16", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Help members polish end-of-semester demos",
  },
  {
    rowNumber: 15,
    id: "HNG-14",
    title: "Week 15 Last Week Hangout & Study Jam [Tentative]",
    date: "2027-04-23",
    startTime: "3:00 PM",
    endTime: "5:00 PM",
    bookByDate: shiftIsoDate("2027-04-23", -4),
    preferredSpace: "Charles Library / SERC Small Room (6–15 ppl)",
    bookedRoom: "",
    roomStatus: "Not Booked",
    hostOfficer: "Rotating Officer",
    notes: "Finals study hangout & wrap-up (Classes end Apr 26)",
  },
];

// Mutable in-memory store for local preview/demo mode
const demoState = {
  events: seedEvents.map((e) => ({ ...e })),
  meetings: seedMeetings.map((m) => ({ ...m })),
  hangouts: seedHangouts.map((h) => ({ ...h })),
  stars: seedStars.map((s) => ({ ...s })),
  paperwork: seedPaperwork.map((p) => ({ ...p })),
  roster: seedRoster.map((r) => ({ ...r })),
};

export function getDemoSnapshot(): OpsSnapshot {
  const events: ClubEvent[] = demoState.events.map((ev) => {
    const g = computeEventGuardrails(ev.date, ev.complexity, ev.status);
    return {
      ...ev,
      prepDate: g.prepDate,
      escalateDate: g.escalateDate,
      cutoffDate: g.cutoffDate,
      daysUntil: g.daysUntil,
      guardrailAlert: g.label,
      severity: g.severity,
    };
  });

  return {
    mode: "demo",
    syncedAt: new Date().toISOString(),
    sheetUrl: `https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/edit`,
    calendarUrl: `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(MASTER_CALENDAR_ID)}`,
    opsDocUrl: OPS_DOC_URL,
    events,
    meetings: demoState.meetings.map((m) => ({ ...m })),
    hangouts: demoState.hangouts.map((h) => ({ ...h })),
    stars: demoState.stars.map((s) => ({ ...s })),
    starsSummary: computeStarsProgress(demoState.stars),
    paperwork: demoState.paperwork.map((p) => ({ ...p })),
    roster: demoState.roster.map((r) => ({ ...r })),
  };
}

export function mutateDemoEvent(
  eventId: string,
  patch: Partial<{
    status: BookingStatus;
    refNumber: string;
    confirmedRoom: string;
    headcount: number;
    announcementStatus: "Not Drafted" | "Draft Pending Approval" | "Approved & Posted" | "N/A";
  }>
): boolean {
  const target = demoState.events.find((e) => e.id === eventId);
  if (!target) return false;
  if (patch.status) target.status = patch.status;
  if (patch.refNumber !== undefined) target.refNumber = patch.refNumber;
  if (patch.confirmedRoom !== undefined) target.confirmedRoom = patch.confirmedRoom;
  if (patch.headcount !== undefined && Number.isFinite(patch.headcount)) target.headcount = patch.headcount;
  if (patch.announcementStatus) target.announcementStatus = patch.announcementStatus;
  return true;
}

export function mutateDemoStars(
  starsId: string,
  patch: Partial<{ assignedOfficer: string; status: StarsStatus }>
): boolean {
  const target = demoState.stars.find((s) => s.id === starsId);
  if (!target) return false;
  if (patch.assignedOfficer !== undefined) target.assignedOfficer = patch.assignedOfficer;
  if (patch.status) target.status = patch.status;
  return true;
}

export function mutateDemoMeeting(
  meetingId: string,
  patch: Partial<{ location: string; roomStatus: RoomStatus }>
): boolean {
  const target = demoState.meetings.find((m) => m.id === meetingId);
  if (!target) return false;
  if (patch.location !== undefined) target.location = patch.location;
  if (patch.roomStatus) target.roomStatus = patch.roomStatus;
  return true;
}

export function mutateDemoHangout(
  hangoutId: string,
  patch: Partial<{
    preferredSpace: string;
    bookedRoom: string;
    roomStatus: HangoutRoomStatus;
    hostOfficer: string;
    notes: string;
  }>
): boolean {
  const target = demoState.hangouts.find((h) => h.id === hangoutId);
  if (!target) return false;
  if (patch.preferredSpace !== undefined) target.preferredSpace = patch.preferredSpace;
  if (patch.bookedRoom !== undefined) target.bookedRoom = patch.bookedRoom;
  if (patch.roomStatus) target.roomStatus = patch.roomStatus;
  if (patch.hostOfficer !== undefined) target.hostOfficer = patch.hostOfficer;
  if (patch.notes !== undefined) target.notes = patch.notes;
  return true;
}

export function addDemoHangout(input: {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  preferredSpace: string;
  bookedRoom: string;
  roomStatus: HangoutRoomStatus;
  hostOfficer: string;
  notes: string;
}): WeeklyHangout {
  const nextIdx = demoState.hangouts.length + 1;
  const created: WeeklyHangout = {
    rowNumber: nextIdx + 1,
    id: `HNG-${String(nextIdx).padStart(2, "0")}`,
    title: input.title,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    bookByDate: shiftIsoDate(input.date, -4),
    preferredSpace: input.preferredSpace,
    bookedRoom: input.bookedRoom,
    roomStatus: input.roomStatus,
    hostOfficer: input.hostOfficer,
    notes: input.notes,
  };
  demoState.hangouts.push(created);
  demoState.hangouts.sort((a, b) => a.date.localeCompare(b.date));
  return created;
}

export function mutateDemoPaperwork(
  taskId: string,
  patch: Partial<{ status: PaperworkStatus }>
): boolean {
  const target = demoState.paperwork.find((p) => p.id === taskId);
  if (!target) return false;
  if (patch.status) target.status = patch.status;
  return true;
}

export interface UpsertWorkshopInput {
  eventId?: string;
  title: string;
  type: EventType;
  complexity: EventComplexity;
  date: string;
  startTime: string;
  endTime: string;
  leadPresenter: string;
  preferredRoom: string;
  confirmedRoom?: string;
  headcount?: number;
  notes?: string;
}

export function upsertDemoEvent(input: UpsertWorkshopInput): ClubEvent {
  const existing = input.eventId
    ? demoState.events.find((e) => e.id === input.eventId)
    : undefined;

  if (existing) {
    existing.title = input.title;
    existing.type = input.type;
    existing.complexity = input.complexity;
    existing.date = input.date;
    existing.startTime = input.startTime;
    existing.endTime = input.endTime;
    existing.leadPresenter = input.leadPresenter;
    existing.preferredRoom = input.preferredRoom;
    if (input.confirmedRoom !== undefined) existing.confirmedRoom = input.confirmedRoom;
    if (input.headcount !== undefined) existing.headcount = input.headcount;
    if (input.notes !== undefined) existing.notes = input.notes;
    const g = computeEventGuardrails(existing.date, existing.complexity, existing.status);
    return {
      ...existing,
      prepDate: g.prepDate,
      escalateDate: g.escalateDate,
      cutoffDate: g.cutoffDate,
      daysUntil: g.daysUntil,
      guardrailAlert: g.label,
      severity: g.severity,
    };
  }

  const nextNum = demoState.events.length + 1;
  const newId = input.eventId?.trim() || `EVT-${String(nextNum).padStart(2, "0")}`;
  const created: SeedEvent = {
    rowNumber: demoState.events.length + 2,
    id: newId,
    title: input.title,
    type: input.type,
    complexity: input.complexity,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    leadPresenter: input.leadPresenter || "Alex Rivera (President)",
    status: "Not Started",
    refNumber: "",
    preferredRoom: input.preferredRoom || "SERC Classroom/Lab",
    confirmedRoom: input.confirmedRoom || "",
    headcount: input.headcount ?? 35,
    avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
    announcementStatus: "Not Drafted",
    notes: input.notes || "",
  };
  demoState.events.push(created);
  const g = computeEventGuardrails(created.date, created.complexity, created.status);
  return {
    ...created,
    prepDate: g.prepDate,
    escalateDate: g.escalateDate,
    cutoffDate: g.cutoffDate,
    daysUntil: g.daysUntil,
    guardrailAlert: g.label,
    severity: g.severity,
  };
}

export interface PlanningDocTab {
  tabId: string;
  title: string;
  content: string;
}

export interface PlanningDocData {
  documentId: string;
  title: string;
  url: string;
  mode: "live" | "demo";
  tabs: PlanningDocTab[];
  warning?: string;
}

export function getDemoPlanningDoc(docId?: string): PlanningDocData {
  const id = docId || WORKSHOP_PLANNING_DOC_ID;
  return {
    documentId: id,
    title: "TUDev Spring 2027 Workshop Planning",
    url: `https://docs.google.com/document/d/${id}/edit`,
    mode: "demo",
    tabs: [
      {
        tabId: "t.uxffu2aifzet",
        title: "EVT-01 Kickoff Workshop",
        content: [
          "EVT-01 — Spring 2027 Kickoff & Build Your First API Workshop",
          "Date: Wednesday, Jan 20, 2027 | 5:00 PM - 6:30 PM ET • Location: SERC Classroom / Lab",
          "",
          "Workshop Overview & Goal:",
          "Welcome students back for Spring 2027, share our biweekly workshop schedule, and walk everyone through building and deploying a clean REST API from scratch in under an hour. Designed to be welcoming for beginners while giving experienced developers a fast starter pattern for hackathon and portfolio projects.",
          "",
          "Key Takeaways:",
          "- Quick 10-minute Spring 2027 TUDev roadmap and how to join project teams or workshops",
          "- Hands-on walkthrough: designing clean REST endpoints, validating JSON input, and testing routes",
          "- Live deploy so every attendee leaves with a working public API URL for their portfolio",
          "- Open Q&A and casual networking with other Temple student developers",
          "",
          "Audience & Prerequisites:",
          "Open to all Temple majors and experience levels. No prior backend experience required — just bring a laptop with a browser and GitHub account.",
          "",
          "Links:",
          "- Starter Repo: https://github.com/tudev",
          "- RSVP / Event Page: https://tudev.org/events",
        ].join("\n"),
      },
      {
        tabId: "t.btq8pr742fbi",
        title: "EVT-02 Workshop #2",
        content: [
          "EVT-02 — Biweekly Workshop #2",
          "Date: Wednesday, Feb 3, 2027 | 5:00 PM - 6:30 PM ET • Location: SERC Classroom / Lab",
          "",
          "Workshop Overview & Goal:",
          "Hands-on Git, GitHub pull requests, and CI/CD workflow workshop helping students collaborate cleanly on team repos and class projects.",
          "",
          "Key Takeaways:",
          "- Branching, pull requests, and resolving merge conflicts without panic",
          "- Setting up automated tests with GitHub Actions",
          "- Live collaborative repo exercise in small groups",
        ].join("\n"),
      },
      {
        tabId: "t.6998sbia55y",
        title: "EVT-06 Spring Collab (ACM-W)",
        content: [
          "EVT-06 — TUDev x ACM-W Spring Collab",
          "Date: Friday, Apr 2, 2027 | 5:00 PM - 7:00 PM ET • Location: SERC Lobby / Large Classroom",
          "",
          "Collaboration Overview:",
          "Joint evening hosted by TUDev and ACM-W Temple bringing students together for project building, GitHub/portfolio reviews, and short lightning demos.",
          "",
          "Planned Activities:",
          "- Peer GitHub, resume, and portfolio site feedback stations",
          "- 5-minute lightning demos from TUDev and ACM-W student builders",
          "- Open build tables for side projects, homework help, or hackathon team forming",
        ].join("\n"),
      },
      {
        tabId: "t.0",
        title: "Overview & Index",
        content:
          "TUDev Spring 2027 Workshop Planning Index — Add one tab per biweekly workshop or club collab so the Officer Portal can read your outline and generate 5 TUDev-voice announcement drafts.",
      },
    ],
  };
}
