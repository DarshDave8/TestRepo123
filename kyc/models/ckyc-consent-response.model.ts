// Transcribed from the user-provided consent response model screenshot (2026-10-29).
// Response shapes of the auth and submit endpoints. Most wrap their body in the app's IResponse
// (success flag + messages + body), which is why the services check res.success before reading res.body.
import type { IResponse } from 'src/app/models/base-response.model';
import type { AuthenticationMode } from '../constants/ckyc-onboarding.constants';
import type { ICustomerBasicDetails } from '../../model/customer-basic-details.model';
import type { IUpdateEnquiry } from './ckyc-consent-request.model';

export interface IGetApplicableConsentTypesResponse extends IResponse {
  body: IGetApplicableConsentTypesResponseBody;
}
export interface IGetApplicableConsentTypesResponseBody {
  attemptId: string;
  applicableConsentTypes: Array<AuthenticationMode>; // AUTO (CONSENT_AVAILABLE) = consent already given
  hasEmailAddress: boolean;
  hasMobileNumber: boolean;
  timeStamp: string;
  mobile?: string;
  success: boolean;
}

export interface ITriggerConsentResponse extends IResponse {
  body: ITriggerConsentResponseBody;
}
export interface ITriggerConsentResponseBody {
  attemptId: string;
  consentType: AuthenticationMode;
  timeStamp: string;
}
export interface IValidateConsentResponse extends IResponse {
  body: ICustomerBasicDetails;
}
// DV submit (commit 9689250e).
export interface IUpdateEnquiryResponse {
  body: IUpdateEnquiryResponseBody;
  success: boolean;
}
export interface IUpdateEnquiryResponseBody {
  enquiries: IUpdateEnquiry[];
}
export interface ISubmitCkycResponse {
  body: ISubmitCkycResponseBody;
  success: boolean;
}
export interface ISubmitCkycResponseBody {
  attemptId: string;
  ckycNotFoundSearchKeyInEnquiryResponse: string;
  enquiryId: string;
  enquiryResponseId: string;
  messages: string[];
  success: boolean; // false with success at the top level: the submit was refused, messages say why
}
