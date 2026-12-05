import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ProviderFetchStatus } from 'src/app/models/account.model';
import type { ICustomerBasicDetailsFetch } from 'src/app/nri/profile-creation/ckyc-flow/ckyc-flow.model';
import { CkycEnquiryListComponent } from './ckyc-enquiry-list/ckyc-enquiry-list.component';
import { CkycFaceAuthenticationComponent } from './ckyc-face-authentication/ckyc-face-authentication.component';
import { CkycStepOtpComponent } from './ckyc-step-otp/ckyc-step-otp.component';
import { NonOtpAuthenticationComponent } from './non-otp-authentication/non-otp-authentication.component';
import { CkycFlowStateService } from './services/ckyc-flow-state.service';
import { CkycSearchV2Component } from './ckyc-search-v2/ckyc-search-v2.component';
import { AuthenticationMode, SearchAttemptedPhase } from './constants/ckyc-onboarding.constants';
import { CkycAuthStateService } from './services/ckyc-auth-state.service';
import { CkycErrorAlertComponent } from './ckyc-error-alert/ckyc-error-alert.component';
import { CkycSharedStateService } from './services/ckyc-shared-state.service';
import { CkycEnquiryDetailsComponent } from './ckyc-enquiry-list/ckyc-enquiry-details/ckyc-enquiry-details.component';
import { CkycAuthMethodPickerComponent } from './ckyc-auth-method-picker/ckyc-auth-method-picker.component';

@Component({
  selector: 'app-ckyc-onboarding',
  standalone: true,
  imports: [
    CkycEnquiryListComponent,
    CkycStepOtpComponent,
    NonOtpAuthenticationComponent,
    CkycFaceAuthenticationComponent,
    CkycSearchV2Component,
    CkycErrorAlertComponent,
    CkycEnquiryDetailsComponent,
    CkycAuthMethodPickerComponent,
  ],
  templateUrl: './ckyc-onboarding.component.html',
  styleUrl: './ckyc-onboarding.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
// CkycOnboardingComponent: the CKYC container screen. It has no logic of its own; it wires the services to the
// child screens (search, enquiry list, method picker, OTP / face / non-OTP auth) and reports the result to its parent
// through customerBasicDetailsFetch (SUCCESS with the customer details, or FAILURE).
// Used in two places: Profile Creation (this screen owns the flow) and DV (inside CkycDvFlowComponent, which owns it).
export class CkycOnboardingComponent implements OnInit {
  readonly flow = inject(CkycFlowStateService);
  readonly ckycAuthState = inject(CkycAuthStateService);
  private readonly destroyRef = inject(DestroyRef);
  // Inputs from the parent: which phase (default Profile Creation) and the lead. Output: the fetch result.
  readonly searchAttemptedPhase = input<SearchAttemptedPhase>(SearchAttemptedPhase.PROFILE_CREATION);
  readonly leadId = input<string | null>();
  readonly customerBasicDetailsFetch = output<ICustomerBasicDetailsFetch>();
  readonly ckycSharedStateService = inject(CkycSharedStateService);
  // Enums exposed so the template can compare against them (templates cannot read imports directly).
  phase = SearchAttemptedPhase;
  readonly authMode = AuthenticationMode;
  // 2. Combine your signals into a single computed signal
  // true (the error text) when the enquiry list or the search failed.
  readonly hasAnyError = computed(() => {
    const enquiryListError = this.flow.historyError();
    const enquiryError = this.flow.enquiryError();
    return enquiryListError || enquiryError;
  });
  constructor() {
    // effect: runs again whenever a signal it reads changes. Here: any search/list error -> tell the parent FAILURE.
    // untracked(): the emit runs without adding more signal dependencies to the effect.
    effect(() => {
      const hasError = this.hasAnyError();
      if (hasError)
        untracked(() => {
          this.customerBasicDetailsFetch.emit({ status: ProviderFetchStatus.FAILURE });
        });
    });
    // Manual verification switched on (no record / no usable auth) -> also report FAILURE to the parent.
    effect(() => {
      if (this.ckycSharedStateService.isManualVerificationEnabled()) {
        untracked(() => {
          this.customerBasicDetailsFetch.emit({ status: ProviderFetchStatus.FAILURE });
        });
      }
    });
    // The services are app-wide, so their state does not die with this screen.
    this.destroyRef.onDestroy(() => {
      this.ckycAuthState.resetAuth();
      if (this.searchAttemptedPhase() === SearchAttemptedPhase.PROFILE_CREATION) {
        // Profile Creation: this screen owns the flow; everything goes back to the start.
        this.flow.reset();
        this.ckycSharedStateService.reset();
      } else {
        // DV: the DV flow screen owns the flow and resets it when it closes. Keep the match and the enquiries,
        // which Submit CKYC still needs after this screen is swapped for the validated card.
        this.ckycSharedStateService.setManualVerificationEnabled(false);
        this.flow.enquiryError.set(null);
        this.flow.historyError.set(null);
      }
    });
  }
  // Start of the screen: store phase and lead in the shared state (other services read them from there), forward every
  // validated customer detail to the parent, and load the enquiry list.
  // takeUntilDestroyed(destroyRef): the subscription ends automatically when this component is destroyed.
  ngOnInit(): void {
    this.ckycSharedStateService.setManualVerificationEnabled(false);
    this.ckycSharedStateService.setSearchAttemptedPhase(this.searchAttemptedPhase());
    this.ckycSharedStateService.setLeadId(this.leadId()!);
    this.flow.validatedDetails$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((profileData) => {
      this.customerBasicDetailsFetch.emit({ status: ProviderFetchStatus.SUCCESS, profileData });
    });
    this.flow.loadEnquiries();
  }
}
