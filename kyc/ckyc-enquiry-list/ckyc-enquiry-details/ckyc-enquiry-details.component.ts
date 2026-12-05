// Recovered from screenshots 147114 (both panes) and 147115 (left pane).
// Some pre-existing type/flow inconsistencies are intentionally preserved.
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { CkycFlowStateService } from '../../services/ckyc-flow-state.service';
import { ICkycEnquiryListResponseBody, ICkycSearchResult } from '../../models/ckyc-search-response.model';
import { UserType } from 'src/app/models/account.model';
import { AuthService } from 'src/app/auth/auth.service';
import { CkycAuthStateService } from '../../services/ckyc-auth-state.service';
import { finalize } from 'rxjs';
import { CkycSharedStateService } from '../../services/ckyc-shared-state.service';
import { toCkycPhotoSrc } from '../../utils/ckyc-photo.util';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { approveIcon, faLockIcon, userIcon } from 'src/app/constants/icons.constants';
import { CkycSearchOption } from '../../constants/ckyc-onboarding.constants';
import { CkycErrorAlertComponent } from '../../ckyc-error-alert/ckyc-error-alert.component';

@Component({
  selector: 'app-ckyc-enquiry-details',
  standalone: true,
  imports: [DatePipe, MatButtonModule, FontAwesomeModule, CkycErrorAlertComponent],
  templateUrl: './ckyc-enquiry-details.component.html',
  styleUrl: './ckyc-enquiry-details.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
// CkycEnquiryDetailsComponent: one record (match) card in the enquiry list, also reused on top of the auth screens.
// Shows the record's details and photo (staff only), and its Authenticate button starts authentication for it.
export class CkycEnquiryDetailsComponent implements OnInit {
  readonly approveIcon = approveIcon;
  readonly faLockIcon = faLockIcon;
  readonly userIcon = userIcon;
  // Phase and lead id are set by the onboarding component; the consent calls use the same values.
  private readonly ckycSharedStateService = inject(CkycSharedStateService);
  // Inputs: the enquiry, the record inside it, and the record's index in enquiry.results.
  readonly enquiry = input.required<ICkycEnquiryListResponseBody>();
  readonly match = input.required<ICkycSearchResult>();
  readonly matchIndex = input.required<number>();
  readonly flow = inject(CkycFlowStateService);
  readonly authStore = inject(CkycAuthStateService);
  private readonly destroyRef = inject(DestroyRef);
  CkycSearchOption = CkycSearchOption;
  isStaff = false;
  authService = inject(AuthService);

  // <img> src for the record's photo, or null when there is none.
  readonly photoSource = computed(() => toCkycPhotoSrc(this.match().photo, this.match().photoExt));
  // true while the auth modes load; blocks a second click on Authenticate.
  readonly isProcessing = signal<boolean>(false);
  // This card among all cards of the list: one record of one enquiry.
  private readonly matchKey = computed(() => `${this.match().enquiryId}_${this.matchIndex()}`);
  // This card's Authenticate did not start: the auth error shows in this card, not under the whole list.
  readonly showStartError = computed(() => this.authStore.startFailedMatchKey() === this.matchKey());

  ngOnInit(): void {
    this.isStaff = this.authService.userIdentity?.userType === UserType.STAFF;
  }

  // Authenticate button. Flow:
  // 1. remember this record as the active match (flow service);
  // 2. load the auth modes and build the queue (auth service);
  // 3. success and the queue started -> go to the 'auth' step (picker or first auth screen shows);
  //    otherwise -> forget the match and show the error on this card.
  startAuthentication(): void {
    if (this.isProcessing()) return;
    const enquiryData = this.enquiry();
    const matchData = this.match();
    const currentPhase = this.ckycSharedStateService.searchAttemptedPhase();
    this.isProcessing.set(true);

    // 1. Register active match selection in store
    this.flow.setActiveMatch(enquiryData, this.matchIndex());
    // 2. Load the allowed modes, build this match's auth queue and start it (both phases, no mobile dialog)
    this.authStore
      .loadApplicableModes(
        matchData.enquiryId!,
        matchData.enquiryResponseId ?? '',
        this.ckycSharedStateService.leadId(),
        currentPhase!,
      )
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.isProcessing.set(false)),
      )
      .subscribe((isSuccess) => {
        // (loadApplicableModes catches its own errors and returns false.)
        // startQueue() runs only when the modes loaded (&& stops at the first false).
        if (isSuccess && this.authStore.startQueue()) {
          this.flow.goToStep('auth');
        } else {
          // Authentication did not start: drop the match, so Submit CKYC cannot send an unauthenticated match.
          this.flow.activeMatchSelection.set(null);
          // Show why in this card (modes failed to load, or none is usable).
          this.authStore.markStartFailed(this.matchKey());
        }
      });
  }
}
