(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const endpoint = window.RIVIERA_RADAR_API_URL?.replace(/\/$/, "") + "/api/cacambas";
  const formatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const volume = (liters) => formatter.format(liters / 1000) + " m³";
  const dateLabel = (date) => date.split("-").slice(1).reverse().join("/");
  const title = (kind) => kind === "offer" ? "Espaço em caçamba" : "Pedido de caçamba";
  const materials = { minerais: "Cerâmica, argamassa ou concreto", gesso: "Gesso ou drywall", madeira: "Madeira", misturado: "Outros ou misturados" };
  const states = { pending: "Aguardando confirmação", approved: "Confirmado", used: "Uso registrado", cancelled: "Cancelado" };
  const form = byId("publish-form");
  const editor = byId("editor");
  const codeInput = byId("code");
  let selected;
  let turnstile = false;
  let challenge;
  let challengeScript;
  let manageSequence = 0;
  const storageKey = "riviera-cacambas-registros";
  let saved = [];
  try {
    const value = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(value)) saved = value.filter((item) => /^[a-f0-9]{32}$/.test(item?.code));
  } catch {}

  function node(tag, content, className) {
    const element = document.createElement(tag);
    if (content) element.textContent = content;
    if (className) element.className = className;
    return element;
  }

  function button(label, fn) {
    const element = node("button", label, "radar-button");
    element.type = "button";
    element.addEventListener("click", fn);
    return element;
  }

  async function request(body) {
    const options = { cache: "no-store", signal: AbortSignal.timeout(12000) };
    if (body) Object.assign(options, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const response = await fetch(endpoint, options);
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Não foi possível concluir. Tente novamente.");
    return data;
  }

  async function board() {
    const status = byId("board-status");
    try {
      const data = await request();
      turnstile = data.turnstile;
      for (const kind of ["offer","need"]) {
        const list = byId(kind + "-list");
        const posts = data.posts.filter((post) => post.kind === kind && post.available > 0);
        list.replaceChildren(...posts.map((post) => {
          const card = node("article", "", "cacamba-card");
          card.append(node("h3", "Torre " + post.tower), node("strong", volume(post.available) + (kind === "offer" ? " livres" : " ainda necessários")),
            node("p", materials[post.material] + " · até " + dateLabel(post.until_date)));
          const contact = node("div", "", "cacamba-actions cacamba-public-contact");
          if (post.public_whatsapp) {
            contact.append(whatsapp(post.public_whatsapp, true));
          } else {
            card.append(node("p", "WhatsApp disponível após confirmação pelo morador."));
          }
          contact.append(button(kind === "offer" ? "Pedir espaço" : "Oferecer espaço", () => openEditor(kind, post)));
          card.append(contact);
          return card;
        }));
        if (!posts.length) list.append(node("p", kind === "offer" ? "Nenhuma oferta com saldo no momento." : "Nenhum pedido em aberto no momento."));
      }
      document.querySelectorAll("[data-create]").forEach((item) => { item.disabled = false; });
      status.replaceChildren();
    } catch {
      status.replaceChildren(node("span", "Não foi possível atualizar o mural. "), button("Tentar novamente", board));
    }
  }

  function prepareChallenge() {
    if (!turnstile) return;
    if (!window.RIVIERA_RADAR_TURNSTILE_SITEKEY) {
      byId("editor-status").textContent = "A verificação está indisponível. Tente novamente mais tarde.";
      return;
    }
    if (!challengeScript) {
      challengeScript = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.onload = () => window.turnstile.ready(resolve);
        script.onerror = reject;
        document.head.append(script);
      });
    }
    challengeScript.then(() => {
      if (challenge === undefined) challenge = window.turnstile.render("#challenge", { sitekey: window.RIVIERA_RADAR_TURNSTILE_SITEKEY });
      else window.turnstile.reset(challenge);
    }).catch(() => {
      challengeScript = undefined;
      byId("editor-status").textContent = "Não foi possível carregar a verificação.";
    });
  }

  function openEditor(kind, post) {
    selected = { kind, post };
    form.reset();
    byId("editor-status").textContent = "";
    byId("editor-title").textContent = post ? (kind === "offer" ? "Pedir espaço" : "Oferecer espaço") : (kind === "offer" ? "Tenho espaço" : "Preciso de caçamba");
    byId("editor-context").textContent = post ? "Torre " + post.tower + " · " + materials[post.material] + " · até " + dateLabel(post.until_date) : "";
    const contact = byId("editor-contact");
    contact.replaceChildren();
    contact.hidden = !post;
    if (post?.public_whatsapp) {
      contact.append(whatsapp(post.public_whatsapp, true));
    } else if (post) {
      contact.append(node("p", "Este morador compartilha o WhatsApp após confirmar a combinação. Envie o formulário e acompanhe em Meus registros."));
    }
    const fields = byId("post-fields");
    fields.hidden = fields.disabled = Boolean(post);
    byId("public-phone").hidden = form.elements.publicPhone.disabled = Boolean(post);
    form.elements.publicPhone.checked = !post;
    const requiresAuthorization = post ? kind === "need" : kind === "offer";
    byId("authorization").hidden = !requiresAuthorization;
    form.elements.authorized.required = requiresAuthorization;
    byId("date-label").textContent = kind === "offer" ? "Até que dia a caçamba fica disponível?" : "Até que dia você precisa descartar?";
    byId("volume-label").textContent = requiresAuthorization ? "Quanto você pode oferecer (m³)?" : "Quanto você precisa usar (m³)?";
    form.elements.volume.max = post ? String(post.available / 1000) : "20";
    const localDate = Date.now() - 3 * 3600000;
    form.elements.until.min = new Date(localDate).toISOString().slice(0, 10);
    form.elements.until.max = new Date(localDate + 30 * 86400000).toISOString().slice(0, 10);
    editor.showModal();
    prepareChallenge();
  }

  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch {}
  }

  function renderSaved() {
    byId("saved").replaceChildren(...saved.map((item) => button(item.label, () => showRecord(item.code))));
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector("[type=submit]");
    const fields = new FormData(form);
    const { kind, post } = selected;
    submit.disabled = true;
    byId("editor-close").disabled = true;
    byId("editor-status").textContent = "Enviando…";
    try {
      const data = await request({
        action: post ? "reply" : "create", postId: post?.id, kind,
        tower: fields.get("tower"), material: fields.get("material"), until: fields.get("until"),
        liters: Math.round(Number(fields.get("volume")) * 1000), phone: fields.get("phone"),
        consent: fields.has("consent"), publicPhone: fields.has("publicPhone"),
        authorized: fields.has("authorized"), website: fields.get("website"),
        turnstileToken: challenge === undefined ? undefined : window.turnstile.getResponse(challenge)
      });
      saved.unshift({ code: data.code, label: (post ? "Resposta · " : "") + title(kind) + " · " + dateLabel(post?.until_date || fields.get("until")) });
      persist();
      renderSaved();
      editor.close();
      byId("meus").scrollIntoView();
      codeInput.focus({ preventScroll: true });
      await Promise.all([showRecord(data.code, "Enviado. Guarde o código privado abaixo."), board()]);
    } catch (error) {
      byId("editor-status").textContent = error.message;
      if (challenge !== undefined) window.turnstile.reset(challenge);
    } finally {
      submit.disabled = false;
      byId("editor-close").disabled = false;
    }
  });

  function whatsapp(phone, isPublic = false) {
    const formatted = "(" + phone.slice(0, 2) + ") " + phone.slice(2, 7) + "-" + phone.slice(7);
    const link = node("a", isPublic ? "WhatsApp " + formatted : "Combinar pelo WhatsApp", "radar-button");
    const message = isPublic
      ? "Olá! Vi seu anúncio no mural de caçambas do Riviera Plantas. Podemos conversar sobre o material, o volume e a data?"
      : "Olá! Combinamos pelo mural de caçambas do Riviera Plantas. Podemos confirmar o material, o volume, o local e o horário?";
    link.href = "https://wa.me/55" + phone + "?text=" + encodeURIComponent(message);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  async function change(event, code, action, fields = {}) {
    const target = event.currentTarget;
    target.disabled = true;
    const status = byId("manage-status");
    status.textContent = "Salvando…";
    try {
      await request({ code, action, ...fields });
      if (action === "remove") {
        saved = saved.filter((item) => item.code !== code);
        persist();
        renderSaved();
        if (codeInput.value === code) {
          codeInput.value = "";
          byId("manage-result").replaceChildren();
          status.textContent = "Registro removido.";
        }
      } else if (codeInput.value === code) {
        await showRecord(code, "Atualizado.");
      }
      await board();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      target.disabled = false;
    }
  }

  function renderRecord(data, code, result) {
    if (data.reply) {
      const reply = data.reply;
      const state = reply.closed && reply.state === "pending" ? "Anúncio encerrado" : states[reply.state];
      result.append(node("h3", title(reply.kind) + " · Torre " + reply.tower),
        node("p", volume(reply.liters) + " · " + state + " · até " + dateLabel(reply.until_date)));
      if (reply.phone) result.append(whatsapp(reply.phone));
      if (!reply.closed && ["pending","approved"].includes(reply.state)) {
        result.append(button("Cancelar resposta", (event) => {
          if (confirm("Cancelar esta resposta?")) change(event, code, "cancel");
        }));
      }
      return;
    }
    const { post, replies } = data;
    const controls = node("div", "", "cacamba-actions");
    if (!post.closed && Object.hasOwn(post, "public_phone")) {
      const isPublic = post.public_phone === 1;
      controls.append(button(isPublic ? "Ocultar meu WhatsApp do mural" : "Mostrar meu WhatsApp no mural", (event) => {
        if (!isPublic && !confirm("Mostrar seu número de WhatsApp neste anúncio para qualquer pessoa que acesse o mural?")) return;
        change(event, code, "set-contact-visibility", { publicPhone: !isPublic });
      }));
    }
    if (!post.closed) controls.append(button("Encerrar anúncio", (event) => {
      if (confirm("Encerrar e retirar este anúncio do mural?")) change(event, code, "close");
    }));
    controls.append(button("Excluir registro", (event) => {
      if (confirm("Excluir este anúncio e todas as suas respostas?")) change(event, code, "remove");
    }));
    result.append(node("h3", title(post.kind) + " · Torre " + post.tower),
      node("p", (post.closed ? "Encerrado · " : "") + volume(post.available) + " de " + volume(post.liters) + " no saldo · até " + dateLabel(post.until_date)), controls);
    if (!replies.length) result.append(node("p", "Ainda não há respostas."));
    for (const reply of replies) {
      const card = node("article", "", "cacamba-card");
      const actions = node("div", "", "cacamba-actions");
      card.append(node("p", volume(reply.liters) + " · " + states[reply.state]), actions);
      if (reply.phone) actions.append(whatsapp(reply.phone));
      if (reply.state === "pending" && !post.closed) {
        const approve = button("Confirmar volume", (event) => change(event, code, "approve", { replyId: reply.id }));
        approve.disabled = post.available < reply.liters;
        actions.append(approve);
      }
      if (["pending","approved"].includes(reply.state)) actions.append(button("Cancelar", (event) => {
        if (confirm("Cancelar esta combinação?")) change(event, code, "cancel", { replyId: reply.id });
      }));
      if (reply.state === "approved") actions.append(button("Registrar uso", (event) => {
        const value = prompt("Quanto foi usado em m³? Informe um valor até " + volume(reply.liters) + ".", String(reply.liters / 1000).replace(".", ","));
        if (value === null) return;
        const actual = Math.round(Number(value.replace(",", ".")) * 1000);
        if (!Number.isInteger(actual) || actual < 50 || actual > reply.liters || actual % 50) {
          byId("manage-status").textContent = "Informe um valor de 0,05 m³ até o volume reservado, em passos de 0,05 m³.";
          return;
        }
        change(event, code, "used", { replyId: reply.id, liters: actual });
      }));
      result.append(card);
    }
  }

  async function showRecord(code, message = "") {
    const sequence = ++manageSequence;
    codeInput.value = code;
    const status = byId("manage-status");
    const result = byId("manage-result");
    result.replaceChildren();
    status.textContent = message || "Consultando…";
    try {
      const data = await request({ action: "manage", code });
      if (sequence !== manageSequence) return;
      renderRecord(data, code, result);
      status.textContent = message;
    } catch (error) {
      if (sequence === manageSequence) status.textContent = (message ? message + " " : "") + error.message;
    }
  }

  document.querySelectorAll("[data-create]").forEach((item) => item.addEventListener("click", () => openEditor(item.dataset.create)));
  byId("editor-close").addEventListener("click", () => editor.close());
  editor.addEventListener("cancel", (event) => {
    if (byId("editor-close").disabled) event.preventDefault();
  });
  byId("lookup").addEventListener("submit", (event) => {
    event.preventDefault();
    showRecord(codeInput.value.trim().toLowerCase());
  });
  renderSaved();
  board();
})();
