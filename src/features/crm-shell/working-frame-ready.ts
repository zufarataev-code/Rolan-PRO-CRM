import { decodeWorkingRecordId } from "./working-record-address";

/** Readiness describes the section actually painted, not the URL it is about to render. */
export function workingSectionRendered(targetHash: string, observed: {
  hash: string;
  themed: boolean;
  view: string;
  orderId: string;
  contactId?: string;
  contactPainted?: boolean;
  newProject: boolean;
  agentOpen: boolean;
}) {
  if (!observed.themed || observed.hash !== targetHash) return false;
  const project = /^#\/order\/([^/]+)\/?$/.exec(targetHash);
  if (project) return observed.view === "orderDetails" && observed.orderId === decodeWorkingRecordId(project[1]);
  const contact = /^#\/contact\/([^/]+)\/?$/.exec(targetHash);
  if (contact) return Boolean(observed.contactPainted && observed.view === "clientProfile" && observed.contactId === decodeWorkingRecordId(contact[1]));
  const section = /^#\/section\/([A-Za-z]+)\/?$/.exec(targetHash);
  if (section) return observed.view === section[1];
  switch (targetHash) {
    case "#/new-project": return observed.view === "orders" && observed.newProject;
    case "#/ai": return observed.agentOpen;
    case "#/inbox":
    case "#/notifications": return observed.view === "notifications";
    case "#/service-pricing": return observed.view === "servicePricing";
    case "#/installer-operations": return observed.view === "installerOps";
    default: return false;
  }
}
