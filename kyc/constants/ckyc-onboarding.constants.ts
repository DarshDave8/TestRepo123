// Recovered from the photographed constants (lines 1-61).
// SOURCE GAP: the original constants file continues beyond the photograph.
// These are the enum members explicitly visible in that photograph.
import { GENDER, GenderDesc, ORIGIN_RELATION_BASED } from 'src/app/nri/profile-categorisation/constant/work-profile.constants';

// Where CKYC runs: during Profile Creation or during DV (Digital Verification). Decides the AUTH_CONFIG list and is
// sent with every CKYC call.
export enum SearchAttemptedPhase {
  PROFILE_CREATION = 'PROFILE_CREATION',
  DIGITAL_VERIFICATION = 'DIGITAL_VERIFICATION',
}
export enum CkycType {
  INDIVIDUAL = 'INDIVIDUAL',
}
// How a CKYC search was made (by CKYC number, documents (OVD), photo, alias (VC), demographic data, or mobile).
export enum CkycSearchOption {
  CKYC = 'CKYC',
  OVD = 'OVD',
  PHOTO = 'PHOTO',
  VC = 'VC',
  DEMOGRAPHIC = 'DEMOGRAPHIC',
  MOBILE = 'MOBILE',
}
// Officially valid document types for an OVD search. UID = Aadhaar.
export enum OvdType {
  UID = 'UID',
  DRIVING_LICENCE = 'DRIVING_LICENCE',
  PASSPORT = 'PASSPORT',
  VOTER_ID = 'VOTER_ID',
  NREGA_JOBCARD = 'NREGA_JOBCARD',
  PAN = 'PAN',
}
export enum CkycStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}
// Auth modes. Note: the enum key and the backend value differ for two of them (MANUAL = 'PHYSICAL',
// CONSENT_AVAILABLE = 'AUTO'); always use the enum, never the string.
export enum AuthenticationMode {
  OTP = 'OTP',
  MANUAL = 'PHYSICAL',
  FACEAUTH = 'FACEAUTH',
  // Consent already given for this record: no consent call, validate consent downloads the data directly.
  CONSENT_AVAILABLE = 'AUTO',
}
// The detail a Manual / Face auth checks against. The order here is the order of the factor nodes in the queue.
export enum AuthFactor {
  DOB = 'DOB',
  RELATION = 'RELATION',
  BIRTHYEARPINCODE = 'BIRTHYEARPINCODE',
}
// OTP resends allowed after the first send (the attempt count shown on the OTP card). Wrong OTPs do not count.
export const CKYC_OTP_MAX_RESENDS = 3;
// Seconds after a send before Resend OTP opens. A resend timer only: the OTP is not expired on our side.
// (The name is kept because existing code refers to it.)
export const CKYC_OTP_TTL_SECONDS = 60;

// ---- CKYC auth queue configuration ----

export type ModeConfiguration = {
  mode: AuthenticationMode;
  enabled: boolean;
  // Leave out for a mode with no factors (OTP): the mode gets one node.
  // If present: one node per factor set to true, in the order AuthFactor declares them (DOB -> RELATION -> ...).
  // If every factor is false, the mode is skipped.
  factors?: Partial<Record<AuthFactor, boolean>>;
  // false = no consent call: the node goes straight to validate ("Download Data"). Leave out for true.
  requiresTrigger?: boolean;
  // true  = the node's first call (consent, or validate when requiresTrigger is false) goes out as soon as the
  //         queue reaches this node.
  // false = the node waits for the user (the "Trigger OTP" button).
  autoTrigger: boolean;
  // Failed trigger calls allowed on one node before moving to the next node. null = unlimited (user re-triggers).
  maxTriggerAttempts: number | null;
  // Failed validate calls allowed on one node. null = unlimited.
  maxValidateAttempts: number | null;
  // Resends ("Resend OTP") allowed on one node after its first send. Leave out for none / not applicable.
  maxResends?: number | null;
  // true = offered in the method picker (radio buttons): nothing is sent until the user picks this mode and a
  // factor, and a used-up node never falls back to the next one (the user goes Back to the enquiries and picks
  // again). Leave out for the queue order, where the next node is sent by itself.
  selectable?: boolean;
};

const ALL_FACTORS: Partial<Record<AuthFactor, boolean>> = {
  [AuthFactor.DOB]: true,
  [AuthFactor.RELATION]: true,
  [AuthFactor.BIRTHYEARPINCODE]: true,
};

// First in every phase. No consent call; validate is called at once. Unlimited validate attempts, so a failed
// download is retried with "Download Data" and never falls back to another mode.
/** Existing consent (AUTO): download CKYC data without triggering fresh consent. */
const CONSENT_AVAILABLE_CONFIG: ModeConfiguration = {
  mode: AuthenticationMode.CONSENT_AVAILABLE,
  enabled: true,
  requiresTrigger: false,
  autoTrigger: true,
  maxTriggerAttempts: null,
  maxValidateAttempts: null,
};

// Per phase, the modes in fallback order. Only modes the backend returns AND enabled here are used.
// A new mode = one more entry, placed where it belongs in the order.
export const AUTH_CONFIG: Record<SearchAttemptedPhase, readonly ModeConfiguration[]> = {
  [SearchAttemptedPhase.DIGITAL_VERIFICATION]: [
    CONSENT_AVAILABLE_CONFIG,
    // Method picker: the user picks Manual / Face / OTP and a factor. A failed send is sent again with Re-trigger
    // (no limit); a failed download ends the attempt (Back to the enquiries). A wrong OTP does not end it.
    /** Manual (physical) authentication using a factor selected by the user. */
    {
      mode: AuthenticationMode.MANUAL,
      enabled: true,
      factors: { ...ALL_FACTORS },
      selectable: true,
      autoTrigger: false,
      maxTriggerAttempts: null,
      maxValidateAttempts: 1,
    },
    /** Face authentication using a factor selected by the user. */
    {
      mode: AuthenticationMode.FACEAUTH,
      enabled: true,
      factors: { ...ALL_FACTORS },
      selectable: true,
      autoTrigger: false,
      maxTriggerAttempts: null,
      maxValidateAttempts: 1,
    },
    /** Digital Verification OTP: trigger consent only after the user selects this method. */
    {
      mode: AuthenticationMode.OTP,
      enabled: true,
      selectable: true,
      autoTrigger: false,
      maxTriggerAttempts: null,
      maxValidateAttempts: null,
      maxResends: CKYC_OTP_MAX_RESENDS,
    },
  ],
  [SearchAttemptedPhase.PROFILE_CREATION]: [
    CONSENT_AVAILABLE_CONFIG,
    /** Profile Creation OTP: trigger consent automatically when this method is reached. */
    {
      mode: AuthenticationMode.OTP,
      enabled: true,
      autoTrigger: true,
      maxTriggerAttempts: 1,
      maxValidateAttempts: null,
      maxResends: CKYC_OTP_MAX_RESENDS,
    },
  ],
};

// Consent status table text: "<mode label> <factor label>", e.g. "Face auth with DOB".
export const AUTH_MODE_LABELS: Record<AuthenticationMode, string> = {
  [AuthenticationMode.FACEAUTH]: 'Face auth',
  [AuthenticationMode.OTP]: 'OTP consent',
  [AuthenticationMode.MANUAL]: 'Manual auth',
  [AuthenticationMode.CONSENT_AVAILABLE]: 'Consent already available',
};
export const AUTH_FACTOR_LABELS: Record<AuthFactor, string> = {
  [AuthFactor.DOB]: 'with DOB',
  [AuthFactor.RELATION]: 'with relation',
  [AuthFactor.BIRTHYEARPINCODE]: 'with year of birth and pincode',
};

// ---- Method picker texts ----
// Adding a mode or a factor: add it to its enum, give it its texts here and in the labels above (these are Records,
// so the build fails until every text exists), then list it in AUTH_CONFIG. The picker, the queue and the calls need
// no other change; a new mode is shown with the standard consent table (Trigger, Download Data, Back).
export const AUTH_MODE_TITLES: Record<AuthenticationMode, string> = {
  [AuthenticationMode.MANUAL]: 'Manual authentication',
  [AuthenticationMode.FACEAUTH]: 'Face authentication',
  [AuthenticationMode.OTP]: 'OTP verification',
  [AuthenticationMode.CONSENT_AVAILABLE]: 'Existing consent',
};
export const AUTH_FACTOR_TITLES: Record<AuthFactor, string> = {
  [AuthFactor.DOB]: 'Date of birth',
  [AuthFactor.RELATION]: 'Relation',
  [AuthFactor.BIRTHYEARPINCODE]: 'Year of birth and pincode',
};
// Optional line under a mode that has no factor to pick.
export const AUTH_MODE_NOTES: Partial<Record<AuthenticationMode, string>> = {
  [AuthenticationMode.OTP]: 'The OTP goes to the registered mobile or email.',
};

export const CKYC_CONSENT_TEXT = 'Placeholder CKYC consent text. The final approved consent declaration will replace this configuration without changing the flow.';

// Select options built from the app's GENDER enum: [{ value, label }].
export const CKYC_GENDER_OPTIONS = Object.values(GENDER).map((value) => ({
  value,
  label: GenderDesc[value],
}));
export const RELATED_PERSON_RELATION_OPTIONS = [
  { value: ORIGIN_RELATION_BASED.SPOUSE, label: 'Spouse' },
  { value: ORIGIN_RELATION_BASED.FATHER, label: 'Father' },
  { value: ORIGIN_RELATION_BASED.MOTHER, label: 'Mother' },
] as const;

// SOURCE GAP: CKYC_SEARCH_METHODS and further original definitions are not
// completely visible, and have not been invented here.

// ---- Errors ----
// Where an error is shown: each part of the flow has its own alert, placed next to that part.
//   enquiry: under the search form · history: in the enquiry list · auth: in the active consent table
//   (or under the match card before a table is on screen) · submit: above Submit CKYC.
export type CkycErrorScope = 'enquiry' | 'history' | 'auth' | 'submit';

// Heading of the alert: names the part of the flow; the message under it says what happened.
export const CKYC_ERROR_TITLES: Record<CkycErrorScope, string> = {
  enquiry: 'CKYC search',
  history: 'Enquiry history',
  auth: 'Authentication',
  submit: 'CKYC submission',
};

// Our messages, used only when the backend sends no message of its own (see utils/ckyc-error.util.ts).
export const CKYC_ERROR_MESSAGES = {
  TRIGGER_ENQUIRIES_FAILED: 'We could not run the CKYC enquiries. Please retrigger them.',
  SEARCH_FAILED: 'We could not complete the CKYC search. Please try again.',
  NO_RECORD_FOUND: 'No CKYC record was found for this search.',
  HISTORY_LOAD_FAILED: 'We could not load the CKYC enquiry history. Please try again.',
  AUTH_MODES_LOAD_FAILED: 'We could not load the authentication methods for this record. Please try again.',
  NO_AUTH_METHODS: 'No authentication method is available for this record.',
  /** Builds the fallback trigger failure message using the authentication method label. */
  CONSENT_TRIGGER_FAILED: (label: string) => `${label} could not be sent. Please try again.`,
  CONSENT_VALIDATE_FAILED: 'We could not verify the consent. Please try again.',
  /** Builds the fallback message when authentication methods have been exhausted. */
  AUTH_METHODS_EXHAUSTED: (label: string) => `${label} failed. No other authentication method is available.`,
  OTP_VERIFY_FAILED: 'The OTP could not be verified. Check the code and try again.',
  OTP_NO_RESENDS_LEFT: 'The OTP has expired and no resends are left. Go back to the enquiry to start again.',
  OTP_EXPIRED: 'The OTP has expired. Resend it to continue.',
  UPDATE_ENQUIRY_FAILED: 'We could not update the CKYC enquiries. Please try again.',
  SUBMIT_FAILED: 'We could not submit the CKYC details. Please try again.',
} as const;

// Why Submit CKYC is disabled (hint under the button in DV), one text per state of the flow.
export const CKYC_SUBMIT_HINTS = {
  ENQUIRIES_NOT_RUN: 'Trigger the CKYC enquiries above to continue.',
  ENQUIRIES_LOADING: 'Loading the CKYC enquiries…',
  CONFIRM_VALIDATED: 'Confirm the validated CKYC details above to submit.',
  AUTHENTICATE_OR_CONFIRM_NONE: 'Authenticate a matching record, or confirm above that none of them belongs to the customer.',
  AUTHENTICATE: 'Authenticate a matching record to submit.',
} as const;
