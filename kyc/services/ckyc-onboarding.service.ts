import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { NRI_FLOW } from 'src/app/constants/api.constants';
import type {
  IGetApplicableConsentTypesRequest,
  ISubmitCkycRequest,
  ITriggerConsentRequest,
  IUpdateEnquiryRequest,
  IValidateConsentRequest,
} from '../models/ckyc-consent-request.model';
import type {
  IGetApplicableConsentTypesResponse,
  ISubmitCkycResponse,
  ITriggerConsentResponse,
  IUpdateEnquiryResponse,
  IValidateConsentResponse,
} from '../models/ckyc-consent-response.model';
import type { CkycEnquiriesRequest, CkycSearchRequest } from '../models/ckyc-search-request.model';
import type { ICkycEnquiryListResponse, ICkycSearchResponse } from '../models/ckyc-search-response.model';
import { ITriggerEnquiriesRequest, ITriggerEnquiriesResponse } from '../models/ckyc-onboarding.model';

@Injectable({ providedIn: 'root' })
// CkycOnboardingService: the only place that talks HTTP for CKYC. One method per backend endpoint, no state, no
// error handling: the state services (CkycFlowStateService, CkycAuthStateService) call these, handle errors and
// keep the results. URLs come from NRI_FLOW.CKYC_FLOW_V2 in the app's api constants. All endpoints are POST.
export class CkycOnboardingService {
  constructor(private readonly httpClient: HttpClient) {}

  // Runs a new CKYC search (by CKYC number, OVD, ...) for the lead.
  enquireCkyc(req: CkycSearchRequest): Observable<ICkycSearchResponse> {
    return this.httpClient.post<ICkycSearchResponse>(NRI_FLOW.CKYC_FLOW_V2.ENQUIRY, req);
  }
  // Lists every search already done for the lead in this phase, with the records each one found.
  getEnquiries(req: CkycEnquiriesRequest): Observable<ICkycEnquiryListResponse> {
    return this.httpClient.post<ICkycEnquiryListResponse>(NRI_FLOW.CKYC_FLOW_V2.ENQUIRIES, req);
  }
  // Asks which auth modes the selected record allows; also returns the attemptId and whether mobile/email exist.
  getApplicableAuthenticationModes(
    req: IGetApplicableConsentTypesRequest,
  ): Observable<IGetApplicableConsentTypesResponse> {
    return this.httpClient.post<IGetApplicableConsentTypesResponse>(
      NRI_FLOW.CKYC_FLOW_V2.GET_AUTHENTICATION_MODES,
      req,
    );
  }
  // Starts one auth mode for the record (e.g. sends the OTP, starts face auth).
  triggerConsent(req: ITriggerConsentRequest): Observable<ITriggerConsentResponse> {
    return this.httpClient.post<ITriggerConsentResponse>(NRI_FLOW.CKYC_FLOW_V2.TRIGGER_CONSENT, req);
  }
  // Separate resend endpoint. Note: the auth state service currently resends through triggerConsent instead.
  reSendOtp(req: ITriggerConsentRequest): Observable<ITriggerConsentResponse> {
    return this.httpClient.post<ITriggerConsentResponse>(NRI_FLOW.CKYC_FLOW_V2.RESEND_OTP, req);
  }
  // Completes the auth (checks the OTP / downloads the data) and returns the customer details on success.
  validateConsent(req: IValidateConsentRequest): Observable<IValidateConsentResponse> {
    return this.httpClient.post<IValidateConsentResponse>(NRI_FLOW.CKYC_FLOW_V2.VALIDATE_CONSENT, req);
  }
  // Starts the enquiries in the backend (its caller in the flow service is not transcribed in this repo).
  triggerEnquiries(req: ITriggerEnquiriesRequest): Observable<ITriggerEnquiriesResponse> {
    return this.httpClient.post<ITriggerEnquiriesResponse>(NRI_FLOW.CKYC_FLOW_V2.TRIGGER_ENQUIRIES_URL, req);
  }
  // Marks records as belonging / not belonging to the customer (used before submit in DV).
  updateEnquiries(req: IUpdateEnquiryRequest): Observable<IUpdateEnquiryResponse> {
    return this.httpClient.post<IUpdateEnquiryResponse>(NRI_FLOW.CKYC_FLOW_V2.UPDATE_ENQUIRY_URL, req);
  }
  // Final CKYC submit for the lead.
  submit(req: ISubmitCkycRequest): Observable<ISubmitCkycResponse> {
    return this.httpClient.post<ISubmitCkycResponse>(NRI_FLOW.CKYC_FLOW_V2.SUBMIT_URL, req);
  }
}
