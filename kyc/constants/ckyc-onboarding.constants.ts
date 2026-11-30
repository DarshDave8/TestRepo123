// Recovered from the photographed constants (lines 1-61).
// SOURCE GAP: the original constants file continues beyond the photograph.
// These are the enum members explicitly visible in that photograph.
import { GENDER, GenderDesc, ORIGIN_RELATION_BASED } from 'src/app/nri/profile-categorisation/constant/work-profile.constants';

export enum SearchAttemptedPhase {
  PROFILE_CREATION = 'PROFILE_CREATION',
  DIGITAL_VERIFICATION = 'DIGITAL_VERIFICATION',
}
export enum CkycType {
  INDIVIDUAL = 'INDIVIDUAL',
}
export enum CkycSearchOption {
  CKYC = 'CKYC',
  OVD = 'OVD',
  PHOTO = 'PHOTO',
  VC = 'VC',
  DEMOGRAPHIC = 'DEMOGRAPHIC',
  MOBILE = 'MOBILE',
}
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
export enum AuthenticationMode {
  OTP = 'OTP',
  MANUAL = 'PHYSICAL',
  FACEAUTH = 'FACEAUTH',
  // Consent already given for this record: no consent call, validate consent downloads the data directly.
  CONSENT_AVAILABLE = 'AUTO',
}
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

// ---- CKYC authentication configuration ----

export type ModeConfiguration = {
  mode: AuthenticationMode;
  // A mode is usable only if enabled here and returned by the backend for the current phase.
  enabled: boolean;
  // Leave out for a mode with no factors (OTP): the mode gets one node.
  // If present: one node per factor set to true, in the order AuthFactor declares them (DOB -> RELATION -> ...).
  // If every factor is false, the mode is skipped.
  factors?: Partial<Record<AuthFactor, boolean>>;
  // false = no consent call: the node goes straight to validate ("Download Data"). Leave out for true.
  requiresTrigger?: boolean;
  // true = send the initial request when this method starts (triggerConsent or validateConsent).
  // false = wait for the user's selection or trigger action.
  autoTrigger: boolean;
  // Maximum failed trigger calls for this method. null = unlimited re-triggers.
  // At the limit, a picked method stays failed; a non-picker method ends the flow and flags manual verification.
  maxTriggerAttempts: number | null;
  // Maximum failed validate calls for this method. null = unlimited retries.
  // At the limit the method is marked FAILED; no other method is started automatically.
  maxValidateAttempts: number | null;
  // Maximum successful OTP resends after the initial send. Wrong OTPs and failed resends do not count.
  // Omit for non-OTP methods (no resend action).
  maxResends?: number | null;
  // true = offer this method and its enabled factors in the picker; send only after the user selects one.
  // Omit for non-picker methods. To change a failed method, go Back to the enquiries and select again.
  selectable?: boolean;
};

// Shared factor defaults for Manual and Face authentication; override per mode to disable a factor.
const ALL_FACTORS: Partial<Record<AuthFactor, boolean>> = {
  [AuthFactor.DOB]: true,
  [AuthFactor.RELATION]: true,
  [AuthFactor.BIRTHYEARPINCODE]: true,
};

// AUTO takes precedence over other applicable modes. Skip triggerConsent and call validateConsent directly.
// Unlimited validation attempts allow retrying Download Data without selecting another method.
const CONSENT_AVAILABLE_CONFIG: ModeConfiguration = {
  mode: AuthenticationMode.CONSENT_AVAILABLE,
  enabled: true,
  requiresTrigger: false,
  autoTrigger: true,
  maxTriggerAttempts: null,
  maxValidateAttempts: null,
};

// Per-phase allowlist and display order. Only enabled modes returned by the backend are available.
// Keep AUTO first for direct validation; this order does not define an automatic fallback chain.
export const AUTH_CONFIG: Record<SearchAttemptedPhase, readonly ModeConfiguration[]> = {
  [SearchAttemptedPhase.DIGITAL_VERIFICATION]: [
    CONSENT_AVAILABLE_CONFIG,
    // Without AUTO, show the method picker even if only one option is available.
    // Manual/Face: unlimited trigger retries, one failed validation ends the selected attempt.
    // OTP: unlimited validation retries, with at most CKYC_OTP_MAX_RESENDS successful resends.
    {
      mode: AuthenticationMode.MANUAL,
      enabled: true,
      factors: { ...ALL_FACTORS },
      selectable: true,
      autoTrigger: false,
      maxTriggerAttempts: null,
      maxValidateAttempts: 1,
    },
    {
      mode: AuthenticationMode.FACEAUTH,
      enabled: true,
      factors: { ...ALL_FACTORS },
      selectable: true,
      autoTrigger: false,
      maxTriggerAttempts: null,
      maxValidateAttempts: 1,
    },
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
    // AUTO is preferred; otherwise OTP starts automatically without opening the picker.
    // One failed initial trigger ends the flow and flags manual verification; wrong OTPs remain retryable.
    CONSENT_AVAILABLE_CONFIG,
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
  CONSENT_TRIGGER_FAILED: (label: string) => `${label} could not be sent. Please try again.`,
  CONSENT_VALIDATE_FAILED: 'We could not verify the consent. Please try again.',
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
