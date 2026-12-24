// Registers Tab's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method on App.page, the page object script.js exports, so the
// assistant and the page's own buttons share one set of rules. This module imports
// script.js by the same URL index.html loads it from, so both use the same page state.
import { App } from "./script.js";

/**
 * Describes the invoice page's operations as actions the agents can call.
 *
 * The runtime checks arguments against inputSchema before execute runs, and asks the
 * visitor to confirm "irreversible" actions first. Operations refuse bad input by
 * returning {ok: false, reason, field} and change nothing then.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getInvoiceStateAction());
    actions.register(SiteActions.createInvoiceAction());
    actions.register(SiteActions.checkPaymentsAction());
    actions.register(SiteActions.voidInvoiceAction());
  }

  /**
   * Describe the read action that returns the page's data and state.
   *
   * :return: The action definition.
   */
  static getInvoiceStateAction() {
    return {
      name: "get_invoice_state",
      description: "Read the payout wallet, every invoice (reference, client, amount, currency, note, status, payment link), the invoice list's version, the last chain check, today's date and the page's own facts with their text. Call it before answering anything about an invoice or the wallet, and again in each turn that needs it: the visitor can also change the page by hand.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getInvoiceState,
    };
  }

  /**
   * Return a fresh copy of the page state.
   *
   * :return: The page state as plain JSON data.
   */
  static getInvoiceState() {
    return App.page.getState();
  }

  /**
   * Describe the write that creates one invoice and its payment link.
   *
   * :return: The action definition.
   */
  static createInvoiceAction() {
    return {
      name: "create_invoice",
      description: "Call it only when the visitor asks for a new invoice. Creates the invoice on the page and returns its payment link. Needs a payout wallet on the page first: without one it refuses and says so. The reference is optional; leave it out and the page numbers it. The visitor can void the invoice afterwards, so this is not confirmed first.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["client", "amount", "currency"],
        properties: {
          client: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "The client name the visitor gave.",
          },
          amount: {
            type: "number",
            minimum: 0,
            maximum: 1000000,
            description: "The amount, above zero, in the currency chosen. SOL invoices are at most 10,000. The site refuses zero and anything over its own limits.",
          },
          currency: {
            type: "string",
            enum: ["SOL", "USDC"],
            description: "The currency the visitor asked for.",
          },
          reference: {
            type: "string",
            maxLength: 32,
            description: "Optional invoice reference, 3 to 32 characters of letters, digits, dot, dash or underscore. Leave it out unless the visitor gave one.",
          },
          note: {
            type: "string",
            maxLength: 200,
            description: "Optional line on what the invoice is for.",
          },
        },
      },
      execute: SiteActions.createInvoice,
    };
  }

  /**
   * Create the invoice through the page's own operation.
   *
   * :param args: The validated arguments.
   * :return: The new invoice with its link and the list's new version, or a refusal.
   */
  static createInvoice(args) {
    return App.page.createInvoice(args);
  }

  /**
   * Describe the write that reads the chain for payments.
   *
   * :return: The action definition.
   */
  static checkPaymentsAction() {
    return {
      name: "check_payments",
      description: "Call it only when the visitor asks whether an invoice has been paid, or asks you to check the chain. Reads the payout wallet's last 25 mainnet transactions and marks any invoice paid whose reference appears in a transfer memo to that wallet. Only copies what the chain shows onto the page; it cannot mark an invoice paid that the chain does not show. Returns how many were checked and which were marked, or a refusal when the chain cannot be read.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.checkPayments,
    };
  }

  /**
   * Run the chain check through the page's own operation.
   *
   * :return: The check's result, or a refusal.
   */
  static checkPayments() {
    return App.page.checkPayments();
  }

  /**
   * Describe the irreversible void that the visitor must confirm.
   *
   * :return: The action definition.
   */
  static voidInvoiceAction() {
    return {
      name: "void_invoice",
      description: "Void one unpaid invoice, so its payment link is no longer offered. First call website_get_invoice_state in the turn you call this and wait for its result: this needs the current version, and results from earlier turns are not kept. The browser asks the visitor to confirm. The site refuses a paid invoice, a void one, and a stale expectedVersion. Returns the reference and the new version.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["reference", "expectedVersion"],
        properties: {
          reference: {
            type: "string",
            minLength: 3,
            maxLength: 32,
            description: "The invoice reference from website_get_invoice_state.",
          },
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "The latest invoice-list version in this turn: from website_get_invoice_state, or from a change made after that read.",
          },
        },
      },
      execute: SiteActions.voidInvoice,
    };
  }

  /**
   * Void the invoice through the same operation the page uses.
   *
   * :param args: The validated, visitor-confirmed arguments.
   * :return: The reference and new version, or {ok: false, reason} when the site refuses.
   * :raises Error: Only on an unexpected failure; the runtime then reports "unknown".
   */
  static voidInvoice(args) {
    return App.page.voidInvoice(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
