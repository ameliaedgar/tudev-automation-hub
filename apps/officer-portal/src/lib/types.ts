export type EventType = "Workshop" | "Club Collab" | "Partner Event" | "Special Event";
export type EventComplexity = "Simple" | "Complex (Food/Large)";
export type BookingStatus = "Not Started" | "Brief Drafted" | "Submitted" | "Confirmed" | "Canceled";
export type AnnouncementStatus = "Not Drafted" | "Draft Pending Approval" | "Approved & Posted" | "N/A";
export type RoomStatus = "Not Booked" | "Booked" | "Virtual/Backup";
export type HangoutRoomStatus = "Not Booked" | "Booked" | "Open Lounge / Backup" | "Skipped";
export type StarsStatus = "Unassigned" | "Assigned" | "Attended" | "Verified in Owl Connect" | "Missed";
export type PaperworkStatus = "Not Started" | "Draft Ready" | "In Progress" | "Completed";

export type GuardrailSeverity =
  | "booked"
  | "canceled"
  | "completed"
  | "past_cutoff"
  | "escalate"
  | "book_now"
  | "complex_prep"
  | "on_track";

export interface ClubEvent {
  rowNumber: number;
  id: string;
  title: string;
  type: EventType;
  complexity: EventComplexity;
  date: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  leadPresenter: string;
  prepDate: string;
  escalateDate: string;
  cutoffDate: string;
  daysUntil: number;
  guardrailAlert: string;
  severity: GuardrailSeverity;
  status: BookingStatus;
  refNumber: string;
  preferredRoom: string;
  confirmedRoom: string;
  headcount: number;
  avNeeds: string;
  announcementStatus: AnnouncementStatus;
  notes: string;
}

export interface OfficerMeeting {
  rowNumber: number;
  id: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  studyRoomReminderDate: string;
  location: string;
  roomStatus: RoomStatus;
  agendaFocus: string;
  notesLink: string;
}

export interface WeeklyHangout {
  rowNumber: number;
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  bookByDate: string; // T-4 small room booking reminder
  preferredSpace: string;
  bookedRoom: string;
  roomStatus: HangoutRoomStatus;
  hostOfficer: string;
  notes: string;
}

export interface StarsItem {
  rowNumber: number;
  id: string;
  name: string;
  category: string;
  date: string;
  timeLocation: string;
  points: number;
  assignedOfficer: string;
  backupOfficer: string;
  status: StarsStatus;
  notes: string;
}

export interface AdvisorPaperworkItem {
  rowNumber: number;
  id: string;
  title: string;
  category: string;
  dueDate: string;
  prepDate: string;
  owner: string;
  draftApprovalRequired: boolean;
  status: PaperworkStatus;
  notes: string;
}

export interface RosterMember {
  name: string;
  role: string;
  email: string;
  rosterStatus: string;
  notes: string;
}

export interface StarsSummary {
  earnedPoints: number;
  plannedPoints: number;
  totalCatalogPoints: number;
  currentLevel: number;
  levelLabel: string;
  nextTierTarget: number;
  pointsToNextTier: number;
  progressPercent: number;
}

export interface OpsSnapshot {
  mode: "live" | "demo";
  syncError?: string;
  syncedAt: string;
  sheetUrl: string;
  calendarUrl: string;
  opsDocUrl: string;
  events: ClubEvent[];
  meetings: OfficerMeeting[];
  hangouts: WeeklyHangout[];
  stars: StarsItem[];
  starsSummary: StarsSummary;
  paperwork: AdvisorPaperworkItem[];
  roster: RosterMember[];
}

export interface HealthCheckItem {
  id: string;
  name: string;
  status: "ok" | "warn" | "error";
  summary: string;
  detail: string;
  actionHint?: string;
}

export interface HealthReport {
  overall: "ok" | "warn" | "error";
  mode: "live" | "demo";
  checkedAt: string;
  checks: HealthCheckItem[];
}

export interface PortalUser {
  name: string;
  email: string;
  role: string;
  isDemo: boolean;
}
