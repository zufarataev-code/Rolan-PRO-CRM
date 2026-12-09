"use client";

/**
 * The project card. Owner, 2026-12-08: «карточка в карточке — недопустимо» and «в карточке клиента нажимаю
 * „КП“ — открывается другая карточка клиента, где снова выбор КП». This address used to draw its own copy of
 * the project (rings, stage line, «следующий шаг») and opened the real working card on top of it in a side
 * panel, with a second stage line, a second search and a second «+ Проект».
 *
 * Now there is ONE card: the frame itself (shell.tsx) shows the working project card for /crm/projects/<id>
 * in the one working CRM that is already running for the visit, so it opens at once, and every stage —
 * consultation, measurement, «КП» — opens its window right in that card. This page draws nothing of its own.
 */
export default function CrmProjectPageView() {
  return null;
}
