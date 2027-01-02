import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { getRequestSession } from "@/lib/auth/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { getEnv } from "@/lib/env";
import { BEFORE_PAINT_SCRIPT } from "@/features/legacy-crm/before-paint";
import { ROLE_TESTING_HTML } from "@/features/legacy-crm/role-testing";
import { PULSE_THEME_HTML } from "@/features/legacy-crm/pulse-theme";
import { DESIGN_THEME_HTML } from "@/features/legacy-crm/design-theme";
import { INTERFACE_LAYER_HTML } from "@/features/legacy-crm/interface-layer";
import { EMBED_FRAME_HEAD_HTML, EMBED_FRAME_HTML } from "@/features/legacy-crm/embed-frame";
import { BACK_FORWARD_RELOAD_HTML, browserHasPage, legacyPageForSession, loadLegacyPage } from "@/features/legacy-crm/page-cache";
import { currentReleaseId } from "@/features/legacy-crm/release";
import { isPrivilegedLegacyWorkspaceRole } from "@/features/legacy-crm/field-workspace";
import { directProjectExitHtml, fieldEntryHtml, singleEntryHtml } from "@/features/legacy-crm/single-entry";
import { directProjectMenuHtml } from "@/features/legacy-crm/direct-project-menu";
import { directCrmWorkspaceEnabled } from "@/features/legacy-crm/working-ui-address";
import { FIELD_CARD_COOKIE, fieldCabinet } from "@/features/crm-shell/field-cabinet";
import { fieldHashPaths, fieldViewPaths } from "@/features/crm-shell/field-sections";
import { CRM_LEGACY_SECTIONS } from "@/features/crm-shell/nav";
import { CRM_THEME_HTML } from "@/features/crm-shell/theme-preference";
import { ACADEMY_READABLE_HTML } from "@/features/legacy-crm/academy-readable";
import { INSTALLER_CABINET_HTML } from "@/features/legacy-crm/installer-cabinet";
import { INSTALLER_DAY_HTML } from "@/features/legacy-crm/installer-day-ui";
import { CLIENT_ENGLISH_HTML } from "@/features/legacy-crm/client-english-script";
import { PHONE_TOPBAR_HTML } from "@/features/legacy-crm/phone-topbar";
import { PERIOD_BAR_CSS } from "@/features/period-bar/period-bar-css";

export const dynamic = "force-dynamic";

/**
 * Owner, 2026-11-28: «чтобы CRM мгновенно открывалась». The copy of the workspace
 * kept on this device is shown at once only to an office sign-in (owner or
 * manager, whose workspace does not depend on project assignments) and only to the same sign-in: the same
 * employee, the same roles and the same mode («глазами сотрудника» or not).
 * Another employee on the same phone gets no copy and waits for the server.
 */
function deviceViewKey(session: NonNullable<Awaited<ReturnType<typeof getRequestSession>>>) {
  // A field employee's workspace (and an installer's services) depends on the
  // projects assigned to them right now, which a copy from an earlier visit
  // cannot know: they get no copy and wait for the server, as before.
  // The owner sees the whole workspace whatever other roles they have.
  const owner = session.roles.includes(ROLE_CODES.OWNER);
  if (!owner && (!isPrivilegedLegacyWorkspaceRole(session.roles) || session.roles.includes(ROLE_CODES.INSTALLER))) return "";
  const identity = [
    session.user.user_id,
    [...session.roles].sort().join(","),
    [...(session.user.legacy_user_ids ?? [])].sort().join(","),
    session.preview ? "preview" : "own",
  ].join("|");
  return createHash("sha256").update(identity).digest("base64url").slice(0, 32);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export async function GET(request: NextRequest) {
  const session = await getRequestSession(request);
  const env = getEnv();
  const publicAppUrl = env.appUrl;

  if (!session) {
    return NextResponse.redirect(new URL("/login", publicAppUrl));
  }

  const canUseWorkspace = [
    ROLE_CODES.OWNER,
    ROLE_CODES.MANAGER,
    ROLE_CODES.CONSULTANT,
    ROLE_CODES.INSTALLER,
  ].some((role) => session.roles.includes(role));

  if (!canUseWorkspace) {
    return NextResponse.redirect(new URL("/", publicAppUrl));
  }

  // During "view as employee" the owner is looking, not the employee: never
  // send the owner to the employee's password-change screen.
  if (session.user.must_change_password && !session.preview) {
    return NextResponse.redirect(new URL("/change-password", publicAppUrl));
  }

  // The legacy file + production-stages.js + «Кабинет проекта» (project-cabinet.js) +
  // «Пульт владельца» (owner-board.js), stitched once per release and kept in memory
  // (src/features/legacy-crm/page-cache.ts) instead of ~2 s of CPU on every open.
  const page = await loadLegacyPage();
  const employeeLoginUrl = new URL("/login", publicAppUrl).toString();
  const googleMapsBootstrapPatch = `
    <script>
      window.__ROLANPRO_GOOGLE_MAPS_API_KEY__ = ${JSON.stringify(env.googleMapsApiKey)};
      window.__ROLANPRO_RELEASE__ = ${JSON.stringify(currentReleaseId())};
    </script>
  `;

  const teamAccessPatch = `
    <script>
      (() => {
        const employeeLoginUrl = ${JSON.stringify(employeeLoginUrl)};
        const apiMessage = (payload, fallback) => payload?.errors?.[0]?.message || payload?.error?.message || fallback;

        window.copyTeamLoginUrl = async function copyTeamLoginUrl(button) {
          try {
            await navigator.clipboard.writeText(employeeLoginUrl);
            if (button) {
              const original = button.textContent;
              button.textContent = 'Скопировано';
              setTimeout(() => { button.textContent = original; }, 1400);
            }
          } catch (error) {
            window.prompt('Скопируйте ссылку для входа', employeeLoginUrl);
          }
        };

        // The login email lives in PostgreSQL; the legacy card may hold an older
        // value. The dialog opens only with the server account's email, so a
        // quick Save (or a re-render) can never send the stale address back.
        async function loadTeamAccessAccount(legacyUserId, cardEmail) {
          try {
            const response = await fetch('/api/v1/team', { cache: 'no-store' });
            const list = await response.json();
            if (!response.ok) return { error: apiMessage(list, 'Не удалось загрузить учётную запись сотрудника.') };
            const members = Array.isArray(list?.data) ? list.data : [];
            const knownEmail = String(cardEmail || '').trim().toLowerCase();
            const member = members.find(
              (item) => Array.isArray(item.legacyUserIds) && item.legacyUserIds.includes(legacyUserId),
            ) || (knownEmail ? members.find(
              (item) => String(item.email || '').trim().toLowerCase() === knownEmail,
            ) : null);
            if (!member?.email) return { error: 'Серверная учётная запись сотрудника не найдена. Создайте её в разделе «Сотрудники».' };
            return { member };
          } catch (error) {
            console.error('[Team access] account lookup failed', error);
            return { error: 'Сервер не ответил. Закройте окно и попробуйте ещё раз.' };
          }
        }

        // Every open, close or change of a dialog bumps a generation number, so a
        // dialog whose data was still loading knows the owner has moved on — even
        // when the screen is back to «no dialog» or shows identical markup.
        function installModalGeneration(target) {
          if (Object.getOwnPropertyDescriptor(target, 'modal')?.set) return;
          let current = target.modal;
          window.__modalGeneration = window.__modalGeneration || 0;
          Object.defineProperty(target, 'modal', {
            configurable: true,
            enumerable: true,
            get() { return current; },
            set(value) {
              if (value !== current) window.__modalGeneration += 1;
              current = value;
            },
          });
        }
        installModalGeneration(state);

        window.openTeamMemberAccess = async function openTeamMemberAccess(legacyUserId) {
          const user = getUser(legacyUserId);
          if (!user) return;

          // A «Загружаю…» dialog opens at once, so the screen behind it is not
          // used meanwhile. The access dialog replaces it only if nothing else
          // happened while the account loaded: a newer click, any dialog opened
          // or closed, or another section opened wins.
          const request = (window.__teamAccessRequest || 0) + 1;
          window.__teamAccessRequest = request;
          state.modal =
            '<div class="modal-backdrop" onclick="if(event.target===this) closeModal()">' +
              '<div class="modal-content workspace-modal p-6">' +
                '<h3 class="font-semibold text-lg mb-1">Доступ: ' + academyEsc(user.name) + '</h3>' +
                '<p class="text-sm text-gray-500">Загружаю учётную запись…</p>' +
              '</div>' +
            '</div>';
          render();
          const modalGenerationWhenClicked = window.__modalGeneration;
          const viewWhenClicked = state.view;
          window.__teamAccessLegacyUserId = legacyUserId;
          const account = await loadTeamAccessAccount(legacyUserId, user.email || '');
          const loadingStillShown = window.__modalGeneration === modalGenerationWhenClicked;
          if (
            window.__teamAccessRequest !== request
            || !loadingStillShown
            || state.view !== viewWhenClicked
          ) {
            // Another section was opened under our «Загружаю…»: do not leave it hanging.
            if (window.__teamAccessRequest === request && loadingStillShown) closeModal();
            return;
          }
          const serverEmail = account.member?.email || '';
          window.__teamAccessCurrentEmail = serverEmail;

          state.modal =
            '<div class="modal-backdrop" onclick="if(event.target===this) closeModal()">' +
              '<div class="modal-content workspace-modal p-6">' +
                '<h3 class="font-semibold text-lg mb-1">Доступ: ' + academyEsc(user.name) + '</h3>' +
                '<p class="text-xs text-gray-500 mb-4">Измените почту для входа. Новый пароль задавайте только при необходимости — старый пароль система не показывает.</p>' +

                '<label>Почта для входа</label>' +
                '<input id="tm-email" type="email" autocomplete="email" value="' + academyEsc(serverEmail) + '" placeholder="name@rolan-pro.com"' + (account.member ? '' : ' disabled') + '>' +

                '<label class="mt-3">Новый временный пароль</label>' +
                '<div class="flex gap-2">' +
                  '<input id="tm-password" type="password" autocomplete="new-password" placeholder="Оставьте пустым, чтобы не менять">' +
                  '<button class="btn-ghost text-sm whitespace-nowrap" onclick="generateTeamAccessPassword()">Сгенерировать</button>' +
                '</div>' +
                '<div class="text-xs text-gray-500 mt-1">Если задать новый пароль, сотрудник сменит его при следующем входе.</div>' +

                '<div class="mt-4 p-3 rounded-lg bg-blue-50 border border-blue-100">' +
                  '<div class="text-xs font-semibold text-blue-900 mb-1">Ссылка сотруднику</div>' +
                  '<div class="text-xs text-blue-800 break-all">' + academyEsc(employeeLoginUrl) + '</div>' +
                  '<button class="btn-ghost text-sm mt-2" onclick="copyTeamLoginUrl(this)">Копировать ссылку</button>' +
                  '<div class="text-xs text-gray-500 mt-2">Это обычный вход на сервер. Сотруднику не нужно скачивать HTML-файл или хранить CRM на телефоне.</div>' +
                '</div>' +

                '<div id="tm-error" class="text-sm text-red-600 mt-3' + (account.error ? '' : ' hidden') + '">' + academyEsc(account.error || '') + '</div>' +

                '<div class="flex gap-2 mt-5">' +
                  '<button class="btn-primary flex-1" onclick="submitTeamMemberAccess()"' + (account.member ? '' : ' disabled') + '>Сохранить</button>' +
                  '<button class="btn-ghost" onclick="closeModal()">Отмена</button>' +
                '</div>' +
              '</div>' +
            '</div>';
          render();
        };

        window.generateTeamAccessPassword = function generateTeamAccessPassword() {
          const input = document.getElementById('tm-password');
          if (!input) return;
          input.value = suggestTeamPassword();
          input.type = 'text';
        };

        window.submitTeamMemberAccess = async function submitTeamMemberAccess() {
          const legacyUserId = String(window.__teamAccessLegacyUserId || '').trim();
          const currentEmail = String(window.__teamAccessCurrentEmail || '').trim().toLowerCase();
          const email = String(document.getElementById('tm-email')?.value || '').trim().toLowerCase();
          const password = String(document.getElementById('tm-password')?.value || '').trim();

          if (!legacyUserId) {
            return showTeamError('Не удалось определить сотрудника. Закройте окно и откройте доступ ещё раз.');
          }
          if (!email || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
            return showTeamError('Укажите корректную почту сотрудника.');
          }
          if (password && password.length < 12) {
            return showTeamError('Пароль должен быть не короче 12 символов.');
          }

          try {
            const listResponse = await fetch('/api/v1/team', { cache: 'no-store' });
            const list = await listResponse.json();
            if (!listResponse.ok) {
              return showTeamError(apiMessage(list, 'Не удалось загрузить сотрудников.'));
            }

            const members = Array.isArray(list?.data) ? list.data : [];
            const member = members.find(
              (item) => Array.isArray(item.legacyUserIds) && item.legacyUserIds.includes(legacyUserId),
            ) || (currentEmail ? members.find(
              (item) => String(item.email || '').trim().toLowerCase() === currentEmail,
            ) : null);

            if (!member) {
              return showTeamError('Сотрудник не найден в серверной системе доступов. Создайте ему серверный аккаунт или проверьте почту.');
            }

            const updatePayload = { email, legacyUserId };
            if (password) updatePayload.password = password;

            const updateResponse = await fetch('/api/v1/team/' + member.userId, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(updatePayload),
            });
            const updateResult = await updateResponse.json();
            if (!updateResponse.ok) {
              return showTeamError(apiMessage(updateResult, 'Не удалось обновить доступ сотрудника.'));
            }
            const savedEmail = String(updateResult?.data?.email || '').trim().toLowerCase();
            if (savedEmail !== email) {
              return showTeamError('Сервер не сохранил новую почту. Обновите страницу и попробуйте ещё раз.');
            }

            // An employee with several field roles has one card per role: every
            // linked card shows the new login, not only the one that was opened.
            const linkedIds = new Set([legacyUserId, ...(Array.isArray(member.legacyUserIds) ? member.legacyUserIds : [])]);
            linkedIds.forEach((id) => { const card = getUser(id); if (card) card.email = savedEmail; });
            const legacyUser = getUser(legacyUserId);
            save();
            window.__teamAccessCurrentEmail = savedEmail;

            if (password) {
              return showTeamPasswordResult(
                'Доступ обновлён',
                member.fullName || legacyUser?.name || 'Сотрудник',
                email,
                password,
              );
            }

            closeModal();
            render();
            if (typeof cloudStatus === 'function') cloudStatus('Доступ сотрудника обновлён', 'green');
          } catch (error) {
            console.error('[Team access] update failed', error);
            showTeamError('Сервер не ответил. Попробуйте ещё раз.');
          }
        };
      })();
    </script>
  `;

  // Employee cards are derived from PostgreSQL on the server (see
  // src/features/team/directory.ts); the old in-browser directory sync that
  // re-rendered on every navigation is gone. Owners get a link to the
  // canonical employee screen.
  const teamDirectoryPatch = session.roles.includes(ROLE_CODES.OWNER) && !session.preview ? `
    <style>
      #rolanpro-team-overlay { position: fixed; inset: 0; z-index: 2147483000; background: rgba(15,23,42,.48); display: grid; place-items: center; padding: 14px; }
      #rolanpro-team-frame { width: min(980px, 100%); height: min(94dvh, 980px); border: 0; border-radius: 6px; background: #f1f5f9; box-shadow: 0 24px 80px rgba(15,23,42,.28); }
      @media (max-width: 640px) { #rolanpro-team-overlay { padding: 0; } #rolanpro-team-frame { height: 100dvh; border-radius: 0; } }
      #rolanpro-bank-overlay { position: fixed; inset: 0; z-index: 2147483000; background: rgba(15,23,42,.48); display: grid; place-items: center; padding: 14px; }
      #rolanpro-bank-frame { width: min(1000px, 100%); height: min(94dvh, 1000px); border: 0; border-radius: 6px; background: #f1f5f9; box-shadow: 0 24px 80px rgba(15,23,42,.28); }
      @media (max-width: 640px) { #rolanpro-bank-overlay { padding: 0; } #rolanpro-bank-frame { height: 100dvh; border-radius: 0; } }
    </style>
    <script id="rolanpro-team-screen-link">
      (() => {
        // Employee management is part of this CRM: it opens as an overlay
        // inside /legacy-crm (same pattern as the calculator).
        // The directory lives in PostgreSQL. Every way of closing the overlay
        // (button, backdrop) reloads the CRM after a change, so assignment
        // lists and roles are never stale.
        let teamChanged = false;
        window.closeRolanProTeam = function closeRolanProTeam() {
          const overlay = document.getElementById('rolanpro-team-overlay');
          if (!overlay) return;
          overlay.remove();
          if (teamChanged) location.reload();
        };
        window.openRolanProTeam = function openRolanProTeam() {
          document.getElementById('rolanpro-team-overlay')?.remove();
          const overlay = document.createElement('div');
          overlay.id = 'rolanpro-team-overlay';
          overlay.innerHTML = '<iframe id="rolanpro-team-frame" title="Сотрудники" src="/legacy-crm/team?embed=1"></iframe>';
          overlay.addEventListener('click', (event) => { if (event.target === overlay) window.closeRolanProTeam(); });
          document.body.appendChild(overlay);
        };
        window.addEventListener('message', (event) => {
          if (event.origin !== window.location.origin) return;
          if (event.data?.type === 'rolanpro-team-changed') teamChanged = true;
          if (event.data?.type === 'rolanpro-team-close') window.closeRolanProTeam();
          if (event.data?.type === 'rolanpro-bank-close') window.closeRolanProBank();
        });

        // «Деньги → Счета и карты»: bank and card feeds through Plaid (owner only).
        window.closeRolanProBank = function closeRolanProBank() {
          document.getElementById('rolanpro-bank-overlay')?.remove();
          window.dispatchEvent(new CustomEvent('rolanpro-bank-closed'));
        };
        window.openRolanProBank = function openRolanProBank() {
          document.getElementById('rolanpro-bank-overlay')?.remove();
          const overlay = document.createElement('div');
          overlay.id = 'rolanpro-bank-overlay';
          overlay.innerHTML = '<iframe id="rolanpro-bank-frame" title="Счета и карты" src="/legacy-crm/bank?embed=1"></iframe>';
          overlay.addEventListener('click', (event) => { if (event.target === overlay) window.closeRolanProBank(); });
          document.body.appendChild(overlay);
        };
        const originalRenderAccounting = window.renderAccounting;
        if (typeof originalRenderAccounting === 'function') {
          window.renderAccounting = function renderAccountingWithBank() {
            // Inside «Деньги» the tab «Счета и карты» is right above: no second door to it.
            if (document.documentElement.dataset.rpEmbed === '1') return originalRenderAccounting.apply(this, arguments);
            return '<div class="card p-4 mb-4 flex items-center justify-between gap-3 flex-wrap">'
              + '<div><div class="font-black">🏦 Счета и карты</div>'
              + '<div class="text-sm text-gray-500">Балансы и операции из банков и карт — автоматически, с разнесением по категориям.</div></div>'
              + '<button class="btn-primary" onclick="openRolanProBank()">Открыть счета и карты</button></div>'
              + originalRenderAccounting.apply(this, arguments);
          };
        }

        // The existing «Команда» section keeps phone, photo and pay settings.
        // Roles are edited only in the canonical directory: the old
        // single-role editor would drop secondary roles. The login email may be
        // changed here too — it goes straight to the PostgreSQL account, so the
        // card, the access dialog and the login all show the same address.
        const originalRenderTeam = window.renderTeam;
        if (typeof originalRenderTeam === 'function') {
          window.renderTeam = function renderTeamWithDirectory() {
            return '<div class="card p-4 mb-4 flex items-center justify-between gap-3 flex-wrap">'
              + '<div><div class="font-black">Роли, доступ и «Посмотреть глазами»</div>'
              + '<div class="text-sm text-gray-500">Добавление сотрудников, роли и вход — в едином списке. Здесь — телефон, фото и оплата.</div></div>'
              + '<button class="btn-primary" onclick="openRolanProTeam()">Открыть сотрудников и расценки</button></div>'
              + originalRenderTeam();
          };
        }
        const nativeTeamFetch = window.fetch.bind(window);
        window.fetch = function teamSafeFetch(input, init) {
          const url = typeof input === 'string' ? input : String(input?.url || '');
          const method = String(init?.method || 'GET').toUpperCase();
          const isTeamMemberPatch = method === 'PATCH' && url.includes('/api/v1/team/') && !url.includes('/api/v1/team/preview');
          if (isTeamMemberPatch && typeof init?.body === 'string') {
            try {
              const body = JSON.parse(init.body);
              delete body.roles;
              init = { ...init, body: JSON.stringify(body) };
            } catch (_) { /* not JSON: send as is */ }
          }
          return nativeTeamFetch(input, init);
        };
        new MutationObserver(() => {
          ['tm-edit-role'].forEach((id) => {
            const field = document.getElementById(id);
            if (field && !field.disabled) {
              field.disabled = true;
              field.title = 'Меняется в разделе «Сотрудники»';
            }
          });
        }).observe(document.documentElement, { childList: true, subtree: true });
        if (new URLSearchParams(location.search).get('panel') === 'team') {
          history.replaceState(null, '', location.pathname + location.hash);
          window.requestAnimationFrame(() => window.openRolanProTeam());
        }
      })();
    </script>
  ` : "";

  const previewPatch = session.preview ? `
    <style>
      /* Полоса фиксированной высоты 40px; приложение знает о ней через --rp-topbar-offset
         и укорачивает боковую панель и рабочую область, чтобы ничего не наезжало и не пряталось внизу. */
      html { --rp-topbar-offset: 40px; }
      #rolanpro-preview-bar {
        position: fixed; left: 0; right: 0; top: 0; height: 40px; z-index: 2147483600;
        display: flex; align-items: center; justify-content: center; gap: 10px;
        padding: 0 12px; background: #7c2d12; color: #fff;
        font: 600 13px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      }
      #rolanpro-preview-bar span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      #rolanpro-preview-bar i { font-style: normal; }
      #rolanpro-preview-bar button {
        flex: none; border: 0; border-radius: 4px; padding: 5px 10px; cursor: pointer;
        background: #fff; color: #7c2d12; font: inherit;
      }
      body { padding-top: 40px !important; }
      html[data-rp-embed="1"] #rolanpro-preview-bar { display: none !important; }
      html[data-rp-embed="1"] { --rp-topbar-offset: 0px; }
      html[data-rp-embed="1"] body { padding-top: 0 !important; }
    </style>
    <div id="rolanpro-preview-bar" role="status">
      <span><i>Вы смотрите глазами: </i>${escapeHtml(session.user.full_name)}<i>. Только просмотр — изменения не сохраняются.</i></span>
      <button type="button" onclick="openRoleTesting()">Другие роли</button>
      <button type="button" id="rolanpro-preview-exit">Выйти из просмотра</button>
    </div>
    <script>
      (() => {
        // The server rejects every change during a preview; do not even try,
        // so the page never reports a false "saved locally".
        window.cloudPersist = async function cloudPersistPreview() {
          if (typeof cloudStatus === 'function') cloudStatus('Режим просмотра: изменения не сохраняются', 'blue');
        };
        document.getElementById('rolanpro-preview-exit')?.addEventListener('click', async () => {
          await fetch('/api/v1/team/preview', { method: 'DELETE' }).catch(() => null);
          // Back to «Команда», where the cabinet was opened.
          (window.top || window).location.assign('/crm/team');
        });
      })();
    </script>
  ` : "";

  const calculatorPatch = `
    <style>
      #rolanpro-calculator-overlay {
        position: fixed;
        inset: 0;
        z-index: 2147483000;
        background: rgba(15, 23, 42, .48);
        display: grid;
        place-items: center;
        padding: 14px;
      }
      #rolanpro-calculator-panel {
        width: min(1080px, 100%);
        height: min(92dvh, 920px);
        background: #f8fafc;
        border-radius: 6px;
        overflow: hidden;
        box-shadow: 0 24px 80px rgba(15, 23, 42, .28);
        display: grid;
        grid-template-rows: 54px 1fr;
      }
      #rolanpro-calculator-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 0 14px;
        background: #fff;
        border-bottom: 1px solid #e2e8f0;
        font: 700 15px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        color: #0f172a;
      }
      #rolanpro-calculator-close {
        width: 40px;
        height: 40px;
        border: 1px solid #e2e8f0;
        border-radius: 4px;
        background: #fff;
        font-size: 24px;
        line-height: 1;
        cursor: pointer;
      }
      #rolanpro-calculator-frame { width: 100%; height: 100%; border: 0; background: #f8fafc; }
      .rolanpro-calculator-nav { cursor: pointer; }
      @media (max-width: 640px) {
        #rolanpro-calculator-overlay { padding: 0; }
        #rolanpro-calculator-panel { width: 100%; height: 100dvh; border-radius: 0; }
      }
    </style>
    <script>
      (() => {
        window.closeRolanProCalculator = function closeRolanProCalculator() {
          document.getElementById('rolanpro-calculator-overlay')?.remove();
        };

        window.openRolanProCalculator = function openRolanProCalculator(dealId) {
          // Owner, 2026-11-28: the calculator is the CRM's own (production-stages.js), on the
          // «Услуги и цены» catalog — smart zones and blocks, silicone, extras.
          if (typeof window.openQuickCalculator === 'function') { window.openQuickCalculator(); return; }
          window.closeRolanProCalculator();
          const overlay = document.createElement('div');
          overlay.id = 'rolanpro-calculator-overlay';
          overlay.innerHTML =
            '<div id="rolanpro-calculator-panel">' +
              '<div id="rolanpro-calculator-bar">' +
                '<span>Быстрый калькулятор</span>' +
                '<button id="rolanpro-calculator-close" type="button" aria-label="Закрыть калькулятор">×</button>' +
              '</div>' +
              '<iframe id="rolanpro-calculator-frame" title="Быстрый калькулятор" src="/legacy-crm/calculator?embed=1' + (dealId ? '&deal_id=' + encodeURIComponent(dealId) : '') + '"></iframe>' +
            '</div>';
          overlay.addEventListener('click', (event) => {
            if (event.target === overlay) window.closeRolanProCalculator();
          });
          document.body.appendChild(overlay);
          document.getElementById('rolanpro-calculator-close')?.addEventListener('click', window.closeRolanProCalculator);
        };

        function ensureCalculatorNav() {
          // The /crm menu on a directly opened project card has no «Калькулятор» (it is not in /crm either).
          const navs = Array.from(document.querySelectorAll('nav')).filter((candidate) => !candidate.querySelector('[data-rp-crm-menu]'));
          const nav = navs.find((candidate) =>
            Array.from(candidate.querySelectorAll('.nav-item')).some((item) => String(item.textContent || '').trim().includes('КП')),
          );
          if (!nav || nav.querySelector('[data-rolanpro-calculator-nav="1"]')) return;

          const item = document.createElement('div');
          item.className = 'nav-item rolanpro-calculator-nav';
          item.setAttribute('data-rolanpro-calculator-nav', '1');
          item.title = 'Быстрый калькулятор';
          item.innerHTML = '<span class="nav-icon"><svg class="rp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18H5zM8 7h8M8 11h2M12 11h2M16 11v6M8 15h2M12 15h2M8 18h6"></path></svg></span><span class="nav-label">Калькулятор</span>';
          item.addEventListener('click', () => window.openRolanProCalculator());

          const proposalItem = Array.from(nav.querySelectorAll('.nav-item')).find((candidate) =>
            String(candidate.textContent || '').trim().includes('КП'),
          );
          if (proposalItem?.nextSibling) nav.insertBefore(item, proposalItem.nextSibling);
          else nav.appendChild(item);
        }

${BEFORE_PAINT_SCRIPT}
        const observer = new MutationObserver(() => beforePaint(ensureCalculatorNav));
        observer.observe(document.documentElement, { childList: true, subtree: true });
        window.requestAnimationFrame(ensureCalculatorNav);

        window.addEventListener('message', (event) => {
          if (event.origin !== window.location.origin || event.data?.type !== 'rolanpro-calculator-saved') return;
          if (typeof cloudStatus === 'function') cloudStatus('Расчёт сохранён в сделку', 'green');
        });
      })();
    </script>
  `;

  const roleTestingUi = session.roles.includes(ROLE_CODES.OWNER) || session.preview ? ROLE_TESTING_HTML : "";
  const privilegedWorkspace = session.roles.includes(ROLE_CODES.OWNER) || session.roles.includes(ROLE_CODES.MANAGER);
  const fieldRole = privilegedWorkspace ? null : fieldCabinet(session.roles, request.cookies.get(FIELD_CARD_COOKIE)?.value);
  const privilegedUi = privilegedWorkspace ? `${teamAccessPatch}${calculatorPatch}` : "";
  // The owner's design canvas as one visual layer for every role (2026-10-04).
  const injectedUi = `${DESIGN_THEME_HTML}${googleMapsBootstrapPatch}${teamDirectoryPatch}${privilegedUi}${previewPatch}${PULSE_THEME_HTML}${roleTestingUi}${EMBED_FRAME_HTML}${BACK_FORWARD_RELOAD_HTML}${INTERFACE_LAYER_HTML}${fieldRole ? "" : INSTALLER_CABINET_HTML}${INSTALLER_DAY_HTML}${ACADEMY_READABLE_HTML}${PHONE_TOPBAR_HTML}${CLIENT_ENGLISH_HTML}<style id="rp-period-bar-css">${PERIOD_BAR_CSS}</style>`;
  // A direct project is already the working card. Other office entrances keep
  // the existing dedicated views, including leads and their contact labels.
  const directProject = directCrmWorkspaceEnabled() && request.nextUrl.searchParams.get("workspace") === "project";
  // check=1 keeps the working CRM in place for the browser tests. Every other office visit, including a
  // project opened as its own page, goes to the same screen of /crm.
  const directCheck = directProject && request.nextUrl.searchParams.get("check") === "1";
  const singleEntry = privilegedWorkspace && !directCheck
    ? singleEntryHtml([...CRM_LEGACY_SECTIONS.map((item) => item.key), "servicePricing", "installerOps"])
    : "";
  // Read by the CRM as it starts (the additions above run after it started):
  // which sign-in may see the workspace copy kept on this device.
  const deviceViewUi = `<script>window.__ROLANPRO_DEVICE_VIEW__ = ${JSON.stringify(deviceViewKey(session))};</script>`;
  // Owner, 2026-12-12: leaving the directly opened card returns to /crm, not to the working CRM's own menu.
  // `&check=1` keeps the page in place for the browser checks in e2e/, which drive the working CRM itself.
  const directProjectExit = privilegedWorkspace && !session.preview && directProject && request.nextUrl.searchParams.get("check") !== "1"
    ? directProjectExitHtml([...CRM_LEGACY_SECTIONS.map((item) => item.key), "servicePricing", "installerOps"])
    : "";
  // Owner, 2026-12-13: the directly opened card shows the /crm menu, not the working CRM's old one.
  const directProjectMenu = privilegedWorkspace && !session.preview && directProject
    ? directProjectMenuHtml(session.roles.includes(ROLE_CODES.OWNER) ? "owner" : "manager")
    : "";
  const fieldEntry = fieldRole ? `${fieldEntryHtml(fieldHashPaths(fieldRole))}<script>window.__RP_FIELD_ROLE__ = ${JSON.stringify(fieldRole)}; window.__RP_FIELD_PATHS__ = ${JSON.stringify(fieldViewPaths(fieldRole))}; window.__RP_FIELD_PREVIEW__ = ${JSON.stringify(Boolean(session.preview))};</script>` : "";
  const headUi = `${singleEntry}${fieldEntry}${EMBED_FRAME_HEAD_HTML}${directProjectExit}${directProjectMenu}${CRM_THEME_HTML}${deviceViewUi}`;
  const { html: htmlWithCloudUi, etag } = legacyPageForSession(page, injectedUi, headUi);

  // The page holds code, not CRM data (that comes from /api/v1/legacy-crm/state).
  // The browser keeps its copy and asks every time; while the release and this
  // person's additions are the same, the answer is a short «not modified»
  // instead of 3.4 MB again. The sign-in and role checks above run first.
  const cacheHeaders = { "Cache-Control": "private, no-cache", ETag: etag };
  if (browserHasPage(request.headers.get("if-none-match"), etag)) {
    return new NextResponse(null, { status: 304, headers: cacheHeaders });
  }

  return new NextResponse(htmlWithCloudUi, {
    headers: {
      ...cacheHeaders,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      // Google Maps browser-key restrictions validate the requesting origin.
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
}
