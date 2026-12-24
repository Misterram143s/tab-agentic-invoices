// Tab's page: the payout wallet, the invoices, their Solana Pay links and the on-chain
// payment check. The page's own buttons and the assistant (site-actions.js and site.js)
// call the same methods on App.page, so both follow one set of rules.

/** The USDC mint on Solana mainnet. */
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Public Solana RPC endpoints, tried in order. No key is needed for either. */
const RPC_ENDPOINTS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];

/** Where the page keeps its invoices between visits. */
const STORE_KEY = "tab.invoices.v2";

/**
 * Runs the Tab page and keeps its state.
 *
 * One instance, App.page, exists per page. Every operation checks its whole input first,
 * refuses by returning {ok: false, reason, field} and changes nothing then. Amounts are
 * kept as the numbers the visitor typed, in the invoice's own currency.
 */
export class App {
  /**
   * Three invoices that ship with the page so a first-time visitor, and the assistant,
   * have something to read. They are synthetic: no such clients exist, and none of them
   * has been paid.
   */
  static SAMPLE_INVOICES = [
    {
      reference: "INV-1041",
      client: "Northwind Studio (sample)",
      amount: 2.5,
      currency: "SOL",
      note: "Landing page build, week 1",
      created: "2026-12-18",
      paid: false,
      voided: false,
      signature: null,
    },
    {
      reference: "INV-1042",
      client: "Harbor Lane Coffee (sample)",
      amount: 180,
      currency: "USDC",
      note: "Brand refresh, deposit",
      created: "2026-12-20",
      paid: false,
      voided: false,
      signature: null,
    },
    {
      reference: "INV-1043",
      client: "Marrow Point Pizza (sample)",
      amount: 0.75,
      currency: "SOL",
      note: "Menu page, final invoice",
      created: "2026-12-22",
      paid: false,
      voided: false,
      signature: null,
    },
  ];

  /**
   * The ids of the page's own fact paragraphs, so the assistant reads them from the HTML
   * instead of from instructions.
   */
  static FACTS = {
    whatTabDoes: "fact-what",
    keys: "fact-keys",
    paymentCheck: "fact-check",
    sampleData: "fact-sample",
  };

  /**
   * Ask a public Solana RPC endpoint. Replaced in tests, so no test reaches the network.
   *
   * :param method: The JSON-RPC method name.
   * :param params: Its parameters.
   * :return: The RPC result.
   */
  static rpcCall = async function rpcCall(method, params) {
    let lastError = null;
    for (const endpoint of RPC_ENDPOINTS) {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
        const body = await response.json();
        if (body.error) {
          throw new Error(body.error.message || "RPC error");
        }
        App.rpcEndpoint = endpoint;
        return body.result;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("no reachable RPC endpoint");
  };

  /** The endpoint that last answered, for the page's status pill. */
  static rpcEndpoint = RPC_ENDPOINTS[0];

  /**
   * Build the page object, load the stored invoices and start the page.
   */
  constructor() {
    this.owner = "";
    this.invoices = [];
    this.version = 0;
    this.lastCheck = null;
    this.rpcNote = "";
  }

  /**
   * Read the invoices the last visit stored, or the samples on a first visit.
   *
   * :return: The stored invoices, or a copy of the samples.
   */
  static storedInvoices() {
    try {
      const raw = globalThis.localStorage?.getItem(STORE_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          return list;
        }
      }
    } catch (error) {
      // A browser that blocks storage still gets a working page.
      console.error("Could not read stored invoices", error);
    }
    return JSON.parse(JSON.stringify(App.SAMPLE_INVOICES));
  }

  /**
   * Save the invoices for the next visit. Storage may be blocked; the page still works.
   */
  save() {
    try {
      globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(this.invoices));
    } catch (error) {
      console.error("Could not store the invoices", error);
    }
  }

  /**
   * Start the page: read storage, draw the invoices and wire the buttons.
   */
  start() {
    this.owner = globalThis.localStorage?.getItem("tab.owner") || "";
    this.invoices = App.storedInvoices();
    this.version = 1;
    const ownerField = document.querySelector("#owner");
    if (ownerField) {
      ownerField.value = this.owner;
      ownerField.addEventListener("change", () => {
        this.setOwner(ownerField.value);
        this.renderOwnerInfo();
      });
    }
    document.querySelector("#create")?.addEventListener("click", () => this.onCreate());
    document.querySelector("#check")?.addEventListener("click", () => this.onCheck());
    this.render();
    if (this.owner) {
      this.renderOwnerInfo();
    }
  }

  /**
   * Read the page's data and state for the assistant.
   *
   * :return: The state as plain JSON, with copies rather than live objects.
   */
  getState() {
    return {
      today: App.today(),
      owner: this.owner || null,
      version: this.version,
      invoices: this.invoiceStates(),
      lastCheck: this.lastCheck === null ? null : { ...this.lastCheck },
      pageFacts: this.pageFacts(),
    };
  }

  /**
   * Today's date and time, worked out each time the assistant asks, since the page can
   * stay open past midnight.
   *
   * :return: The date as YYYY-MM-DD and the time as HH:MM.
   */
  static today() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    return {
      date: `${now.getFullYear()}-${month}-${day}`,
      time: `${hours}:${minutes}`,
      day: new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" }).format(now),
    };
  }

  /**
   * Describe the invoices as the page shows them, each with its payment link.
   *
   * :return: One entry per invoice, newest first.
   */
  invoiceStates() {
    const list = [];
    for (const invoice of this.invoices.slice().reverse()) {
      list.push({
        reference: invoice.reference,
        client: invoice.client,
        amount: invoice.amount,
        currency: invoice.currency,
        note: invoice.note,
        created: invoice.created,
        status: invoice.voided ? "void" : invoice.paid ? "paid" : "awaiting payment",
        paymentLink: invoice.voided ? null : this.buildLink(invoice),
        signature: invoice.signature,
        sample: invoice.client.includes("(sample)"),
      });
    }
    return list;
  }

  /**
   * Read the page's own fact paragraphs, so the assistant quotes the page rather than
   * instructions.
   *
   * :return: Each fact by topic, as text.
   */
  pageFacts() {
    const facts = {};
    for (const [topic, id] of Object.entries(App.FACTS)) {
      const element = document.querySelector(`#${id}`);
      facts[topic] = element ? element.textContent.replace(/\s+/g, " ").trim() : null;
    }
    return facts;
  }

  /**
   * Build the Solana Pay transfer link for one invoice.
   *
   * :param invoice: The invoice.
   * :return: The link as a string.
   */
  buildLink(invoice) {
    const payTo = invoice.owner || this.owner;
    if (!payTo) {
      // Without a payout wallet a link would pay nobody. Say so instead of showing one.
      return null;
    }
    const base = `solana:${payTo}?amount=${invoice.amount}&reference=${encodeURIComponent(invoice.reference)}`;
    const memo = `&memo=${encodeURIComponent(`Tab ${invoice.reference}`)}`;
    if (invoice.currency === "USDC") {
      return `${base}&spl-token=${USDC_MINT}${memo}`;
    }
    return base + memo;
  }

  /**
   * Set the payout wallet the links pay into. This changes no invoice.
   *
   * :param address: The wallet address the visitor typed.
   * :return: {ok: true, owner} or a refusal.
   */
  setOwner(address) {
    const owner = String(address ?? "").trim();
    if (owner.length < 32 || owner.length > 44 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(owner)) {
      return App.refusal("A Solana address is 32 to 44 characters of base58: no 0, O, I or l.", "owner");
    }
    this.owner = owner;
    globalThis.localStorage?.setItem("tab.owner", owner);
    this.version += 1;
    return { ok: true, owner };
  }

  /**
   * Check one new invoice before anything is created.
   *
   * :param args: client, amount, currency, reference (optional), note (optional).
   * :return: {ok: true, invoice} with the checked values, or a refusal.
   */
  checkNewInvoice(args) {
    const client = String(args?.client ?? "").trim();
    const currency = String(args?.currency ?? "").trim().toUpperCase();
    const amount = Number(args?.amount);
    let reference = String(args?.reference ?? "").trim().toUpperCase();
    const note = String(args?.note ?? "").trim();
    if (!this.owner) {
      return App.refusal("Set the payout wallet first: the link pays into it.", "owner");
    }
    if (client.length < 1 || client.length > 80) {
      return App.refusal("Give the client a name of 1 to 80 characters.", "client");
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
      return App.refusal("The amount must be a number above zero, at most 1,000,000.", "amount");
    }
    if (currency !== "SOL" && currency !== "USDC") {
      return App.refusal('The currency is "SOL" or "USDC".', "currency");
    }
    if (currency === "SOL" && amount > 10000) {
      return App.refusal("A SOL invoice is at most 10,000 SOL.", "amount");
    }
    if (note.length > 200) {
      return App.refusal("Keep the note to 200 characters.", "note");
    }
    if (reference) {
      if (!/^[A-Z0-9._-]{3,32}$/.test(reference)) {
        return App.refusal("A reference is 3 to 32 characters: letters, digits, dot, dash or underscore.", "reference");
      }
      if (this.invoices.some((invoice) => invoice.reference === reference)) {
        return App.refusal(`There is already an invoice with the reference ${reference}.`, "reference");
      }
    } else {
      reference = this.nextReference();
    }
    return { ok: true, invoice: { reference, client, amount, currency, note } };
  }

  /**
   * Suggest the next free reference, counting up from the highest one on the page.
   *
   * :return: A reference such as INV-1044.
   */
  nextReference() {
    let highest = 1040;
    for (const invoice of this.invoices) {
      const match = /^INV-(\d{3,})$/.exec(invoice.reference);
      if (match) {
        highest = Math.max(highest, Number(match[1]));
      }
    }
    let candidate = highest + 1;
    while (this.invoices.some((invoice) => invoice.reference === `INV-${candidate}`)) {
      candidate += 1;
    }
    return `INV-${candidate}`;
  }

  /**
   * Create an invoice and its payment link. This is what the page's own button calls.
   *
   * :param args: client, amount, currency, reference (optional), note (optional).
   * :return: {ok: true, invoice, link, version} or a refusal.
   */
  createInvoice(args) {
    const checked = this.checkNewInvoice(args);
    if (!checked.ok) {
      return checked;
    }
    const invoice = {
      ...checked.invoice,
      owner: this.owner,
      created: App.today().date,
      paid: false,
      voided: false,
      signature: null,
    };
    this.invoices.push(invoice);
    this.version += 1;
    this.save();
    this.render();
    return { ok: true, invoice: { ...invoice }, link: this.buildLink(invoice), version: this.version };
  }

  /**
   * Check one void before anything changes.
   *
   * :param args: reference and expectedVersion.
   * :return: {ok: true, invoice} or a refusal.
   */
  checkVoid(args) {
    const reference = String(args?.reference ?? "").trim().toUpperCase();
    const expectedVersion = Number(args?.expectedVersion);
    const invoice = this.invoices.find((entry) => entry.reference === reference);
    if (!invoice) {
      return App.refusal(`There is no invoice with the reference ${reference}.`, "reference");
    }
    if (invoice.paid) {
      return App.refusal(`${reference} is already paid. A paid invoice cannot be voided.`, "reference");
    }
    if (invoice.voided) {
      return App.refusal(`${reference} is already void.`, "reference");
    }
    if (!Number.isInteger(expectedVersion) || expectedVersion !== this.version) {
      return App.refusal(
        `The invoice list changed since that read: it is now version ${this.version}. Read the invoices again.`,
        "expectedVersion",
      );
    }
    return { ok: true, invoice: { ...invoice }, link: this.buildLink(invoice) };
  }

  /**
   * Void an invoice: its link stops being offered and it drops out of the payment check.
   *
   * :param args: reference and expectedVersion.
   * :return: {ok: true, reference, version} or a refusal.
   */
  voidInvoice(args) {
    const checked = this.checkVoid(args);
    if (!checked.ok) {
      return checked;
    }
    const invoice = this.invoices.find((entry) => entry.reference === checked.invoice.reference);
    invoice.voided = true;
    this.version += 1;
    this.save();
    this.render();
    return { ok: true, reference: invoice.reference, version: this.version };
  }

  /**
   * Look for a payment to each open invoice in the wallet's recent transactions. A
   * transfer counts when its memo is "Tab <reference>" and the wallet's balance grew.
   *
   * :return: {ok: true, checked, marked, version, rpc} or a refusal when the chain cannot
   *   be read.
   */
  async checkPayments() {
    const open = this.invoices.filter((invoice) => !invoice.paid && !invoice.voided);
    if (!this.owner) {
      return App.refusal("Set the payout wallet first: the check reads its transactions.", "owner");
    }
    if (!open.length) {
      this.lastCheck = { checked: 0, marked: 0, at: App.today().time, note: "no open invoices" };
      return { ok: true, checked: 0, marked: 0, version: this.version, rpc: App.rpcEndpoint };
    }
    let signatures;
    try {
      signatures = await App.rpcCall("getSignaturesForAddress", [this.owner, { limit: 25 }]);
    } catch (error) {
      this.lastCheck = { checked: 0, marked: 0, at: App.today().time, note: `RPC error: ${error.message}` };
      return App.refusal(`The chain could not be read: ${error.message}`, "rpc");
    }
    const marked = [];
    for (const invoice of open) {
      const hit = await this.findPayment(invoice, signatures || []);
      if (hit) {
        invoice.paid = true;
        invoice.signature = hit.signature;
        marked.push(invoice.reference);
      }
    }
    if (marked.length) {
      this.version += 1;
      this.save();
      this.render();
    }
    this.lastCheck = { checked: open.length, marked: marked.length, at: App.today().time, note: marked.join(", ") || "no matching transfer" };
    return { ok: true, checked: open.length, marked: marked.length, references: marked, version: this.version, rpc: App.rpcEndpoint };
  }

  /**
   * Find the transfer that pays one invoice.
   *
   * :param invoice: The open invoice.
   * :param signatures: The wallet's recent signatures, newest first.
   * :return: {signature, lamports} or null.
   */
  async findPayment(invoice, signatures) {
    for (const entry of signatures) {
      let transaction;
      try {
        transaction = await App.rpcCall("getTransaction", [entry.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
      } catch (error) {
        continue;
      }
      if (!transaction) {
        continue;
      }
      const logs = (transaction.meta && transaction.meta.logMessages) || [];
      if (!logs.some((line) => line.includes(`Tab ${invoice.reference}`))) {
        continue;
      }
      const keys = (transaction.transaction.message.accountKeys || []).map((key) => key.pubkey || key);
      const index = keys.indexOf(this.owner);
      if (index === -1) {
        continue;
      }
      const lamports = transaction.meta.postBalances[index] - transaction.meta.preBalances[index];
      if (lamports <= 0) {
        continue;
      }
      return { signature: entry.signature, lamports };
    }
    return null;
  }

  /**
   * Read the wallet's live balance for the line under the field.
   */
  async renderOwnerInfo() {
    const box = document.querySelector("#ownerinfo");
    if (!box) {
      return;
    }
    if (!this.owner) {
      box.textContent = "Paste the wallet you want to be paid into. Tab never asks for a key.";
      return;
    }
    box.textContent = "Checking the address on mainnet…";
    try {
      const balance = await App.rpcCall("getBalance", [this.owner]);
      box.textContent = `Live balance: ${(balance.value / 1e9).toFixed(4)} SOL · address exists on mainnet`;
    } catch (error) {
      box.textContent = `Could not read that address: ${error.message}`;
    }
  }

  /**
   * Handle the page's own create button.
   */
  onCreate() {
    const result = this.createInvoice({
      client: document.querySelector("#client")?.value,
      amount: document.querySelector("#amount")?.value,
      currency: document.querySelector("#cur")?.value,
      reference: document.querySelector("#ref")?.value,
      note: document.querySelector("#note")?.value,
    });
    const status = document.querySelector("#createstat");
    if (!result.ok) {
      if (status) {
        status.textContent = result.reason;
      }
      return;
    }
    if (status) {
      status.textContent = `Invoice ${result.invoice.reference} created.`;
    }
    const ref = document.querySelector("#ref");
    const amount = document.querySelector("#amount");
    const client = document.querySelector("#client");
    const note = document.querySelector("#note");
    if (ref) ref.value = "";
    if (amount) amount.value = "";
    if (client) client.value = "";
    if (note) note.value = "";
  }

  /**
   * Handle the page's own chain-check button.
   */
  async onCheck() {
    const out = document.querySelector("#checkout");
    if (out) {
      out.innerHTML = '<div class="muted">Reading the last 25 transactions for this wallet…</div>';
    }
    const result = await this.checkPayments();
    if (!out) {
      return;
    }
    if (!result.ok) {
      out.innerHTML = `<div class="err">${App.escape(result.reason)}</div>`;
      return;
    }
    if (!result.checked) {
      out.innerHTML = '<div class="muted">No open invoices to check.</div>';
      return;
    }
    out.innerHTML = result.marked
      ? `<div class="ok">${result.marked} invoice${result.marked > 1 ? "s" : ""} marked paid from onchain data.</div>`
      : `<div class="muted">Checked ${result.checked} open invoice${result.checked === 1 ? "" : "s"}. No matching transfer carrying the reference memo in the last 25 transactions.</div>`;
  }

  /**
   * Draw the invoice list.
   */
  render() {
    const box = document.querySelector("#invoices");
    if (!box) {
      return;
    }
    box.innerHTML = "";
    if (!this.invoices.length) {
      box.innerHTML = '<div class="empty">No invoices yet. Create one on the left.</div>';
      return;
    }
    for (const invoice of this.invoices.slice().reverse()) {
      box.append(this.renderInvoice(invoice));
    }
    const pill = document.querySelector("#netpill");
    if (pill) {
      pill.textContent = `mainnet · ${new URL(App.rpcEndpoint).host}`;
    }
  }

  /**
   * Build one invoice card.
   *
   * :param invoice: The invoice to draw.
   * :return: The card element.
   */
  renderInvoice(invoice) {
    const card = document.createElement("div");
    card.className = "invoice";
    const status = invoice.voided ? "void" : invoice.paid ? "paid" : "awaiting";
    const heading = document.createElement("h3");
    heading.innerHTML = `${App.escape(invoice.client)} <span class="badge ${invoice.voided ? "void" : invoice.paid ? "paid" : "unpaid"}">${status}</span>`;
    const meta = document.createElement("div");
    meta.className = "muted";
    meta.textContent = `${invoice.amount} ${invoice.currency} · ref ${invoice.reference}${invoice.note ? ` · ${invoice.note}` : ""}`;
    card.append(heading, meta);
    if (invoice.voided) {
      const note = document.createElement("div");
      note.className = "muted";
      note.textContent = "Voided: this invoice's link is no longer offered.";
      card.append(note);
      return card;
    }
    const link = this.buildLink(invoice);
    if (!link) {
      const note = document.createElement("div");
      note.className = "muted";
      note.textContent = "Set the payout wallet above and this invoice gets its payment link.";
      card.append(note);
      return card;
    }
    const box = document.createElement("div");
    box.className = "linkbox";
    const field = document.createElement("input");
    field.className = "mono";
    field.readOnly = true;
    field.value = link;
    const copy = document.createElement("button");
    copy.className = "ghost";
    copy.textContent = "Copy";
    copy.addEventListener("click", () => {
      navigator.clipboard?.writeText(link);
      copy.textContent = "Copied";
      setTimeout(() => {
        copy.textContent = "Copy";
      }, 1200);
    });
    box.append(field, copy);
    card.append(box);
    if (invoice.signature) {
      const paid = document.createElement("div");
      paid.className = "muted mono";
      paid.textContent = `paid in ${invoice.signature}`;
      card.append(paid);
    }
    return card;
  }

  /**
   * Make text safe to put in HTML.
   *
   * :param value: Any value.
   * :return: The escaped string.
   */
  static escape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[character]));
  }

  /**
   * Build a refusal in the shape every operation uses.
   *
   * :param reason: What the site says, in the visitor's words.
   * :param field: The input the reason is about.
   * :return: The refusal.
   */
  static refusal(reason, field) {
    return { ok: false, reason, field };
  }
}

// Start only on the site's page. Node tests import this file for the class alone.
if (typeof document !== "undefined" && document.querySelector("#invoices")) {
  App.page = new App();
  App.page.start();
}
