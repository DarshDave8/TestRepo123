import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatRadioModule } from '@angular/material/radio';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { backArrowIcon, sendIcon } from 'src/app/constants/icons.constants';
import {
  AUTH_FACTOR_TITLES,
  AUTH_MODE_NOTES,
  AUTH_MODE_TITLES,
  AuthenticationMode,
} from '../constants/ckyc-onboarding.constants';
import { ICkycAuthNodeConfig } from '../models/ckyc-onboarding.model';
import { CkycAuthStateService } from '../services/ckyc-auth-state.service';

// One card: a mode and its nodes (one per factor; a mode without factors, OTP, has one node).
// Built only inside the `groups` computed below; it is view data, never sent to the API.
interface MethodGroup {
  readonly mode: AuthenticationMode; // the card's key (radio value and @for track)
  readonly title: string; // AUTH_MODE_TITLES[mode], or the first node's label if the constants have no title
  readonly hint: string; // the line under the title: "N factors · pick one" or "No factor to pick"
  readonly note: string | null; // AUTH_MODE_NOTES[mode], shown only for modes without factors (e.g. OTP)
  readonly hasFactors: boolean; // true when the nodes carry a subType, so the card renders a factor radio group
  readonly nodes: readonly ICkycAuthNodeConfig[]; // this mode's selectable nodes, in queue order
}

/**
 * Method picker (DV): every selectable mode as a radio button, with its factors as radio buttons under it.
 * Nothing is sent until the user presses Trigger consent. The auth state service then sends the picked node and
 * closes the picker, and that mode's screen takes over. Picking again needs Back and Authenticate.
 *
 * Everything shown comes from the queue (AUTH_CONFIG) and the texts in the constants file, so a new mode or factor
 * appears here without changes to this component.
 *
 * The modes are standalone radio buttons sharing one name, not a mat-radio-group: a group collects every radio
 * button inside it, so it would also take over the factor radio buttons of each card.
 *
 * How it works, end to end:
 * 1. Shown by ckyc-onboarding.component.html while `CkycAuthStateService.awaitingSelection()` is true, i.e. no node
 *    is picked yet (`currentNode()` is null) and at least one node is `selectable` (set from AUTH_CONFIG).
 * 2. No @Input/@Output: it reads `selectableNodes()` from the auth state service and writes back only through
 *    `triggerPickedNode()` and `cancelConsentFlow()`.
 * 3. `groups` turns the flat node list into one card (MethodGroup) per mode.
 * 4. Local UI state is two signals: `selectedMode` (which card) and `selectedNodeId` (which factor in that card).
 *    Both live only here and are lost when the picker closes; nothing reaches the service until Trigger consent.
 * 5. Trigger consent → `triggerPickedNode(id)`: the service stores the node as `currentNode`, which makes
 *    `awaitingSelection()` false, so the host removes this component, and the trigger consent call goes out.
 * 6. Back → `cancelConsentFlow()`: the service resets auth state and returns the flow to the enquiry list.
 */
@Component({
  selector: 'app-ckyc-auth-method-picker',
  standalone: true,
  imports: [MatButtonModule, MatRadioModule, FontAwesomeModule],
  templateUrl: './ckyc-auth-method-picker.component.html',
  styleUrl: './ckyc-auth-method-picker.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CkycAuthMethodPickerComponent {
  // Single source of the nodes and the only place this component sends its choice to.
  private readonly authStore = inject(CkycAuthStateService);
  // Icons for the Back and Trigger consent buttons, exposed to the template.
  readonly backArrowIcon = backArrowIcon;
  readonly sendIcon = sendIcon;

  // groups: the cards of the picker, one MethodGroup per authentication mode.
  //
  // Input: authStore.selectableNodes(), a flat list with one node per mode + factor. The service builds it from
  // AUTH_CONFIG for the current phase and the modes the backend returned; every node except CONSENT_AVAILABLE is
  // selectable, so that mode never gets a card here.
  //
  // Steps:
  // 1. Walk the nodes once and collect them in a Map keyed by mode. A Map keeps insertion order, so the cards come
  //    out in the order each mode first appears in the list (AUTH_CONFIG order), and each card's nodes keep their
  //    list order (the factor radios follow the same order).
  // 2. Turn each Map entry into a MethodGroup:
  //    - hasFactors: read from the first node. A mode's nodes either all have a subType (MANUAL, FACEAUTH) or it has
  //      one node with subType null (OTP), so the first node speaks for the whole card.
  //    - title: AUTH_MODE_TITLES[mode]; the `?? nodes[0].label` fallback only covers a mode missing from that map.
  //    - hint: "1 factor · pick one" / "N factors · pick one" when there are factors, else "No factor to pick".
  //    - note: AUTH_MODE_NOTES[mode] for a mode without factors (OTP), else null. With factors the card shows the
  //      factor radios instead, so the note is never shown there.
  //    - nodes: the mode's nodes as collected in step 1; the template renders one factor radio per node.
  //
  // Example (DV phase, backend returns all modes and factors):
  //   nodes : MANUAL_DOB, MANUAL_RELATION, MANUAL_BIRTHYEARPINCODE, FACEAUTH_DOB, FACEAUTH_RELATION,
  //           FACEAUTH_BIRTHYEARPINCODE, OTP
  //   groups: [ { mode: MANUAL,   title: 'Manual authentication', hint: '3 factors · pick one', note: null, ... },
  //             { mode: FACEAUTH, title: 'Face authentication',   hint: '3 factors · pick one', note: null, ... },
  //             { mode: OTP,      title: 'OTP verification',      hint: 'No factor to pick',
  //               note: 'The OTP goes to the registered mobile or email.', hasFactors: false, nodes: [OTP] } ]
  //   If the backend leaves out a factor, that card simply has fewer factor radios and its hint count drops.
  //
  // It is a computed signal: it recomputes only when selectableNodes() changes (e.g. after the modes load or the
  // auth state resets), not on every change detection. It does not read selectedMode/selectedNodeId, so picking a
  // card or a factor does not rebuild the groups.
  readonly groups = computed<readonly MethodGroup[]>(() => {
    const byMode = new Map<AuthenticationMode, ICkycAuthNodeConfig[]>();
    for (const node of this.authStore.selectableNodes()) {
      const nodes = byMode.get(node.mode) ?? [];
      nodes.push(node);
      byMode.set(node.mode, nodes);
    }
    return [...byMode.entries()].map(([mode, nodes]) => {
      // All nodes of one mode either have a factor (subType) or not, so the first node decides for the card.
      const hasFactors = nodes[0].subType !== null;
      const count = nodes.length;
      return {
        mode,
        title: AUTH_MODE_TITLES[mode] ?? nodes[0].label,
        hint: hasFactors ? `${count} ${count === 1 ? 'factor' : 'factors'} · pick one` : 'No factor to pick',
        note: hasFactors ? null : (AUTH_MODE_NOTES[mode] ?? null),
        hasFactors,
        nodes,
      };
    });
  });

  // The card the user picked; drives the selected styling, the method radio's checked state and which factor group
  // is enabled. null until the first pick.
  readonly selectedMode = signal<AuthenticationMode | null>(null);
  // The id of the node (mode + factor) the user picked; kept private, the template reads selectedNode instead.
  private readonly selectedNodeId = signal<string | null>(null);
  // The full node for selectedNodeId, looked up in the current selectable nodes (null if none or if it disappeared).
  // Enables Trigger consent and fills the "Selected:" line in the footer.
  readonly selectedNode = computed(
    () => this.authStore.selectableNodes().find((node) => node.id === this.selectedNodeId()) ?? null,
  );

  // Picking a mode picks its first factor; the user can change it.
  // Called by the method radio's (change). For a mode without factors the only node is picked, so the
  // footer and Trigger consent are ready straight away.
  selectMode(mode: AuthenticationMode): void {
    const group = this.groups().find((g) => g.mode === mode);
    this.selectedMode.set(mode);
    this.selectedNodeId.set(group?.nodes[0]?.id ?? null);
  }

  // Called by the factor radio group's (change) inside the selected card; only the node changes, the mode stays.
  selectNode(nodeId: string): void {
    this.selectedNodeId.set(nodeId);
  }

  // Text for a factor radio: AUTH_FACTOR_TITLES[subType], else the node's label (also used for nodes without a factor).
  factorTitle(node: ICkycAuthNodeConfig): string {
    return node.subType ? (AUTH_FACTOR_TITLES[node.subType] ?? node.label) : node.label;
  }

  // Trigger consent button. The button is disabled until a node is picked; the null check is a guard.
  // The service ignores the call if it is busy or no longer awaiting a selection, and returns false.
  triggerConsent(): void {
    const node = this.selectedNode();
    if (node) this.authStore.triggerPickedNode(node.id);
  }

  // Back to the enquiry list (same as the Back on the auth screens).
  goBack(): void {
    this.authStore.cancelConsentFlow();
  }
}
