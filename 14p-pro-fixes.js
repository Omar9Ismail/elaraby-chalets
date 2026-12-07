/* Elaraby Pro - 11-item fix pack (addon). Loads after the runtime and patches only what the list needs.
   Everything is wrapped so a failure here can never stop the base app from working. */
(function () {
  "use strict";
  if (window.__proFixes) return;
  window.__proFixes = true;

  function $(id) { return document.getElementById(id); }
  function toast(m) { try { showToast(m); } catch (e) {} }
  function todayStr() { try { return cairoDateStr(); } catch (e) { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); } }
  function who() { try { return currentUser ? (currentUser.fullName || currentUser.username) : ""; } catch (e) { return ""; } }
  function admin() { try { return isAdminSession(); } catch (e) { return false; } }
  function findB(id) { try { return (appDB.bookings || []).find(function (x) { return x.id === id; }); } catch (e) { return null; } }
  function manage(b) { try { return canManageBooking(b); } catch (e) { return false; } }
  function num(n) { return (Number(n) || 0).toLocaleString("en-US"); }

  async function patchBooking(id, mut, note) {
    var b = findB(id);
    if (!b) return false;
    var copy = JSON.parse(JSON.stringify(b));
    var updated = Object.assign({}, b);
    mut(updated);
    try {
      await saveSingleBookingCloud(updated, 0, note);
      Object.keys(b).forEach(function (k) { if (!(k in updated)) delete b[k]; });
      Object.assign(b, updated);
      try { refreshAllUI(); } catch (e) {}
      return true;
    } catch (e) {
      Object.assign(b, copy);
      toast("❌ " + (e && e.message ? e.message : "خطأ"));
      return false;
    }
  }

  /* ---------- modal shell ---------- */
  function ensureModal() {
    var w = $("pfModalWrap");
    if (w) return w;
    w = document.createElement("div");
    w.id = "pfModalWrap";
    w.className = "pf-wrap";
    w.innerHTML = '<div class="pf-card" id="pfCard"></div>';
    document.body.appendChild(w);
    return w;
  }
  function openModal(html) {
    var w = ensureModal();
    $("pfCard").innerHTML = html;
    w.style.display = "flex";
  }
  window.pfCloseModal = function () { var w = $("pfModalWrap"); if (w) { w.style.display = "none"; $("pfCard").innerHTML = ""; } };

  function btn(color, label, onclick) {
    return '<button type="button" class="btn-submit" style="background:' + color + ';margin-top:6px;font-size:11.5px;" onclick="' + onclick + '">' + label + '</button>';
  }

  /* ---------- 1) cancel instead of delete ---------- */
  window.openCancelBookingModal = function (id) {
    var b = findB(id);
    if (!b) return;
    openModal(
      '<h3 class="pf-h3">🚫 إلغاء حجز</h3>' +
      '<div class="pf-sub">' + esc(b.clientName || "") + ' · ' + esc(b.village || "") + ' - ' + esc(b.chaletName || "") + ' · ' + esc(b.receiptNumber || "") + '</div>' +
      '<label class="pf-lb">سبب الإلغاء</label>' +
      '<select id="pfCancelReason" class="pf-inp">' +
      '<option value="العميل لغى">العميل لغى</option>' +
      '<option value="دبل حجز">دبل حجز</option>' +
      '<option value="غلط في البيانات">غلط في البيانات</option>' +
      '<option value="ظروف أخرى">ظروف أخرى</option>' +
      '</select>' +
      '<label class="pf-lb">حالة المبلغ</label>' +
      '<select id="pfCancelMoney" class="pf-inp">' +
      '<option value="مفيش فلوس اتدفعت">مفيش فلوس اتدفعت</option>' +
      '<option value="اترد كامل">اترد كامل</option>' +
      '<option value="اترد جزء">اترد جزء</option>' +
      '<option value="العربون راح">العربون راح</option>' +
      '</select>' +
      '<label class="pf-lb">ملاحظة (اختياري)</label>' +
      '<input id="pfCancelNote" class="pf-inp" type="text" placeholder="تفاصيل إضافية"/>' +
      '<div class="pf-actions">' +
      '<button type="button" class="pf-ok" onclick="pfConfirmCancel(\'' + id + '\')">تأكيد الإلغاء</button>' +
      '<button type="button" class="pf-no" onclick="pfCloseModal()">رجوع</button>' +
      '</div>' +
      (admin() ? '<div class="pf-danger"><button type="button" onclick="pfHardDelete(\'' + id + '\')">🗑️ حذف نهائي (مش هيفضل في السجل)</button></div>' : '')
    );
  };

  window.pfConfirmCancel = async function (id) {
    var reason = ($("pfCancelReason") || {}).value || "ظروف أخرى";
    var moneyState = ($("pfCancelMoney") || {}).value || "";
    var note = (($("pfCancelNote") || {}).value || "").trim();
    window.pfCloseModal();
    var ok = await patchBooking(id, function (u) {
      u.status = "cancelled";
      u.cancelReason = reason;
      u.cancelMoneyState = moneyState;
      u.cancelNote = note;
      u.cancelledAt = Date.now();
      u.cancelledBy = who();
      u.holdExpiresAt = null;
    }, " - إلغاء حجز (" + reason + ")");
    if (ok) toast("✅ الحجز اتلغى وفضل في السجل");
  };

  window.pfHardDelete = function (id) {
    window.pfCloseModal();
    if (typeof deleteBookingById === "function") deleteBookingById(id);
  };

  /* ---------- 4) record a partial payment ---------- */
  window.openPaymentModal = function (id) {
    var b = findB(id);
    if (!b) return;
    openModal(
      '<h3 class="pf-h3">💰 تسجيل دفعة</h3>' +
      '<div class="pf-sub">' + esc(b.clientName || "") + ' · الإجمالي ' + num(b.total) + ' · المدفوع ' + num(b.deposit) + ' · الباقي ' + num(b.remaining) + '</div>' +
      '<label class="pf-lb">المبلغ</label>' +
      '<input id="pfPayAmount" class="pf-inp" type="number" min="1" value="' + (Number(b.remaining) || 0) + '"/>' +
      '<label class="pf-lb">طريقة الدفع</label>' +
      '<select id="pfPayMethod" class="pf-inp">' +
      '<option value="كاش">كاش</option>' +
      '<option value="فودافون كاش">فودافون كاش</option>' +
      '<option value="إنستاباي">إنستاباي</option>' +
      '<option value="تحويل بنكي">تحويل بنكي</option>' +
      '</select>' +
      '<div class="pf-actions">' +
      '<button type="button" class="pf-ok" onclick="pfConfirmPayment(\'' + id + '\')">حفظ الدفعة</button>' +
      '<button type="button" class="pf-no" onclick="pfCloseModal()">رجوع</button>' +
      '</div>'
    );
  };

  window.pfConfirmPayment = async function (id) {
    var amt = Number((($("pfPayAmount") || {}).value || 0));
    var method = ($("pfPayMethod") || {}).value || "كاش";
    if (!(amt > 0)) { toast("اكتب مبلغ صح"); return; }
    window.pfCloseModal();
    var ok = await patchBooking(id, function (u) {
      u.deposit = (Number(u.deposit) || 0) + amt;
      u.remaining = Math.max(0, (Number(u.total) || 0) - u.deposit);
      u.payments = (u.payments || []).concat([{ amount: amt, method: method, at: Date.now(), by: who() }]);
    }, " - تسجيل دفعة " + amt + " (" + method + ")");
    if (ok) toast("✅ اتسجلت دفعة " + num(amt) + " ج.م");
  };

  /* ---------- 2) check-in / check-out / cleaning ---------- */
  window.doCheckIn = async function (id) {
    var ok = await patchBooking(id, function (u) { u.checkedInAt = Date.now(); u.checkedInBy = who(); }, " - تسجيل دخول");
    if (ok) toast("✅ اتسجل دخول العميل");
  };
  window.doCheckOut = async function (id) {
    var ok = await patchBooking(id, function (u) { u.checkedOutAt = Date.now(); u.checkedOutBy = who(); u.cleaningNeeded = true; u.cleaningDone = false; }, " - تسجيل خروج");
    if (ok) toast("✅ اتسجل الخروج — الشاليه محتاج تنظيف");
  };
  window.markCleaned = async function (id) {
    var ok = await patchBooking(id, function (u) { u.cleaningDone = true; u.cleaningDoneAt = Date.now(); }, " - تم التنظيف");
    if (ok) toast("✅ الشاليه بقى جاهز");
  };

  /* ---------- booking card: extra buttons + cancel instead of delete ---------- */
  function decorateCard(h, b) {
    var extra = "";
    var t = todayStr();
    if (b.status !== "cancelled" && manage(b)) {
      if ((Number(b.remaining) || 0) > 0) extra += btn("#16a34a", "💰 تسجيل دفعة", "openPaymentModal('" + b.id + "')");
      if (b.status !== "hold" && b.startDate <= t && !b.checkedInAt) extra += btn("#0ea5e9", "✅ تسجيل دخول", "doCheckIn('" + b.id + "')");
      if (b.checkedInAt && !b.checkedOutAt) extra += btn("#f59e0b", "🚪 تسجيل خروج", "doCheckOut('" + b.id + "')");
      if (b.cleaningNeeded && !b.cleaningDone) extra += btn("#7c3aed", "🧹 تم التنظيف", "markCleaned('" + b.id + "')");
    }
    if (b.status === "cancelled") {
      extra += '<div class="pf-cancel-note">🚫 ملغي — ' + esc(b.cancelReason || "") + ' · ' + esc(b.cancelMoneyState || "") + (b.cancelNote ? ' · ' + esc(b.cancelNote) : "") + '</div>';
    }
    h = h.replace(/<button[^>]*onclick="deleteBookingById\('([^']+)'\)"[^>]*>[\s\S]*?<\/button>/g, function (m, id) {
      if (b.status === "cancelled") return "";
      return btn("#dc2626", "🚫 إلغاء الحجز", "openCancelBookingModal('" + id + "')");
    });
    return h + extra;
  }
  var _card = window.buildBookingCardHTML;
  if (typeof _card === "function") {
    window.buildBookingCardHTML = function (b, photos) {
      var h = _card.apply(this, arguments);
      try { return decorateCard(h, b); } catch (e) { return h; }
    };
  }

  /* ---------- grid: hide cancelled, show cleaning + maintenance ---------- */
  function decorateGrid() {
    var table = $("mainCalendarTable");
    if (!table) return;
    var heads = table.querySelectorAll("thead tr:nth-child(2) th");
    var colOf = {}, i;
    for (i = 0; i < heads.length; i++) colOf[(heads[i].textContent || "").trim()] = i + 2;
    var chalets = appDB.chalets || [];
    var chById = {};
    chalets.forEach(function (c) { chById[c.id] = c.name; });
    var maintIds = {};
    (appDB.maintenanceTickets || []).forEach(function (t) {
      if (t.status === "open" && t.chaletId && t.chaletId !== "office" && t.chaletId !== "other") maintIds[t.chaletId] = true;
    });
    for (i = 0; i < heads.length; i++) {
      var nm = (heads[i].textContent || "").trim();
      var ch = chalets.filter(function (c) { return c.name === nm; })[0];
      if (ch && maintIds[ch.id] && (heads[i].textContent || "").indexOf("🔧") < 0) heads[i].textContent = "🔧 " + nm;
    }
    var rows = table.querySelectorAll("tbody tr");
    var cleaning = (appDB.bookings || []).filter(function (b) { return b.status !== "cancelled" && b.cleaningNeeded && !b.cleaningDone && b.endDate; });
    Array.prototype.forEach.call(rows, function (tr) {
      var d = tr.getAttribute("data-date");
      cleaning.forEach(function (b) {
        if (b.endDate !== d) return;
        var idx = colOf[chById[b.chaletId]];
        if (!idx) return;
        var td = tr.children[idx];
        if (!td || td.querySelector(".pf-clean")) return;
        td.classList.add("pf-clean-cell");
        var s = document.createElement("span");
        s.className = "pf-clean";
        s.textContent = "🧹";
        td.appendChild(s);
      });
      if (Object.keys(maintIds).length) {
        Object.keys(maintIds).forEach(function (cid) {
          var idx2 = colOf[chById[cid]];
          if (!idx2) return;
          var td2 = tr.children[idx2];
          if (!td2 || td2.classList.contains("booked-cell")) return;
          td2.classList.add("pf-maint-cell");
        });
      }
   Everything is wrapped so a failure here can never stop the base app from working. */
(function () {
  "use strict";
  if (window.__proFixes) return;
  window.__proFixes = true;

  function $(id) { return document.getElementById(id); }
  function toast(m) { try { showToast(m); } catch (e) {} }
  function todayStr() { try { return cairoDateStr(); } catch (e) { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); } }
  function who() { try { return currentUser ? (currentUser.fullName || currentUser.username) : ""; } catch (e) { return ""; } }
  function admin() { try { return isAdminSession(); } catch (e) { return false; } }
  function findB(id) { try { return (appDB.bookings || []).find(function (x) { return x.id === id; }); } catch (e) { return null; } }
  function manage(b) { try { return canManageBooking(b); } catch (e) { return false; } }
  function num(n) { return (Number(n) || 0).toLocaleString("en-US"); }

  async function patchBooking(id, mut, note) {
    var b = findB(id);
    if (!b) return false;
    var copy = JSON.parse(JSON.stringify(b));
    var updated = Object.assign({}, b);
    mut(updated);
    try {
      await saveSingleBookingCloud(updated, 0, note);
      Object.keys(b).forEach(function (k) { if (!(k in updated)) delete b[k]; });
      Object.assign(b, updated);
      try { refreshAllUI(); } catch (e) {}
      return true;
    } catch (e) {
      Object.assign(b, copy);
      toast("❌ " + (e && e.message ? e.message : "خطأ"));
      return false;
    }
  }

  /* ---------- modal shell ---------- */
  function ensureModal() {
    var w = $("pfModalWrap");
    if (w) return w;
    w = document.createElement("div");
    w.id = "pfModalWrap";
    w.className = "pf-wrap";
    w.innerHTML = '<div class="pf-card" id="pfCard"></div>';
    document.body.appendChild(w);
    return w;
  }
  function openModal(html) {
    var w = ensureModal();
    $("pfCard").innerHTML = html;
    w.style.display = "flex";
  }
  window.pfCloseModal = function () { var w = $("pfModalWrap"); if (w) { w.style.display = "none"; $("pfCard").innerHTML = ""; } };

  function btn(color, label, onclick) {
    return '<button type="button" class="btn-submit" style="background:' + color + ';margin-top:6px;font-size:11.5px;" onclick="' + onclick + '">' + label + '</button>';
  }

  /* ---------- 1) cancel instead of delete ---------- */
  window.openCancelBookingModal = function (id) {
    var b = findB(id);
    if (!b) return;
    openModal(
      '<h3 class="pf-h3">🚫 إلغاء حجز</h3>' +
      '<div class="pf-sub">' + esc(b.clientName || "") + ' · ' + esc(b.village || "") + ' - ' + esc(b.chaletName || "") + ' · ' + esc(b.receiptNumber || "") + '</div>' +
      '<label class="pf-lb">سبب الإلغاء</label>' +
      '<select id="pfCancelReason" class="pf-inp">' +
      '<option value="العميل لغى">العميل لغى</option>' +
      '<option value="دبل حجز">دبل حجز</option>' +
      '<option value="غلط في البيانات">غلط في البيانات</option>' +
      '<option value="ظروف أخرى">ظروف أخرى</option>' +
      '</select>' +
      '<label class="pf-lb">حالة المبلغ</label>' +
      '<select id="pfCancelMoney" class="pf-inp">' +
      '<option value="مفيش فلوس اتدفعت">مفيش فلوس اتدفعت</option>' +
      '<option value="اترد كامل">اترد كامل</option>' +
      '<option value="اترد جزء">اترد جزء</option>' +
      '<option value="العربون راح">العربون راح</option>' +
      '</select>' +
      '<label class="pf-lb">ملاحظة (اختياري)</label>' +
      '<input id="pfCancelNote" class="pf-inp" type="text" placeholder="تفاصيل إضافية"/>' +
      '<div class="pf-actions">' +
      '<button type="button" class="pf-ok" onclick="pfConfirmCancel(\'' + id + '\')">تأكيد الإلغاء</button>' +
      '<button type="button" class="pf-no" onclick="pfCloseModal()">رجوع</button>' +
      '</div>' +
      (admin() ? '<div class="pf-danger"><button type="button" onclick="pfHardDelete(\'' + id + '\')">🗑️ حذف نهائي (مش هيفضل في السجل)</button></div>' : '')
    );
  };

  window.pfConfirmCancel = async function (id) {
    var reason = ($("pfCancelReason") || {}).value || "ظروف أخرى";
    var moneyState = ($("pfCancelMoney") || {}).value || "";
    var note = (($("pfCancelNote") || {}).value || "").trim();
    window.pfCloseModal();
    var ok = await patchBooking(id, function (u) {
      u.status = "cancelled";
      u.cancelReason = reason;
      u.cancelMoneyState = moneyState;
      u.cancelNote = note;
      u.cancelledAt = Date.now();
      u.cancelledBy = who();
      u.holdExpiresAt = null;
    }, " - إلغاء حجز (" + reason + ")");
    if (ok) toast("✅ الحجز اتلغى وفضل في السجل");
  };

  window.pfHardDelete = function (id) {
    window.pfCloseModal();
    if (typeof deleteBookingById === "function") deleteBookingById(id);
  };

  /* ---------- 4) record a partial payment ---------- */
  window.openPaymentModal = function (id) {
    var b = findB(id);
    if (!b) return;
    openModal(
      '<h3 class="pf-h3">💰 تسجيل دفعة</h3>' +
      '<div class="pf-sub">' + esc(b.clientName || "") + ' · الإجمالي ' + num(b.total) + ' · المدفوع ' + num(b.deposit) + ' · الباقي ' + num(b.remaining) + '</div>' +
      '<label class="pf-lb">المبلغ</label>' +
      '<input id="pfPayAmount" class="pf-inp" type="number" min="1" value="' + (Number(b.remaining) || 0) + '"/>' +
      '<label class="pf-lb">طريقة الدفع</label>' +
      '<select id="pfPayMethod" class="pf-inp">' +
      '<option value="كاش">كاش</option>' +
      '<option value="فودافون كاش">فودافون كاش</option>' +
      '<option value="إنستاباي">إنستاباي</option>' +
      '<option value="تحويل بنكي">تحويل بنكي</option>' +
      '</select>' +
      pfReceiptField("pfPay", "لو العميل دفع بتحويل أو فودافون كاش، ارفع صورة الإيصال.") +
      '<div class="pf-actions">' +
      '<button type="button" class="pf-ok" onclick="pfConfirmPayment(\'' + id + '\')">حفظ الدفعة</button>' +
      '<button type="button" class="pf-no" onclick="pfCloseModal()">رجوع</button>' +
      '</div>'
    );
    pfWirePicker("pfPayRcpt", "pfPayRcptNote", "pay");
  };

  window.pfConfirmPayment = async function (id) {
    var amt = Number((($("pfPayAmount") || {}).value || 0));
    var method = ($("pfPayMethod") || {}).value || "كاش";
    if (!(amt > 0)) { toast("اكتب مبلغ صح"); return; }
    window.pfCloseModal();
    var rc = pfHolder("pay");
    var pay = { amount: amt, method: method, at: Date.now(), by: who() };
    if (rc.data) { pay.receipt = rc.data; pay.receiptName = rc.name; pay.receiptType = rc.type; }
    rc.data = ""; rc.name = ""; rc.type = "";
    var ok = await patchBooking(id, function (u) {
      u.deposit = (Number(u.deposit) || 0) + amt;
      u.remaining = Math.max(0, (Number(u.total) || 0) - u.deposit);
      u.payments = (u.payments || []).concat([pay]);
    }, " - تسجيل دفعة " + amt + " (" + method + ")");
    if (ok) toast("✅ اتسجلت دفعة " + num(amt) + " ج.م");
  };

  /* ---------- 2) check-in / check-out / cleaning ---------- */
  window.doCheckIn = async function (id) {
    var ok = await patchBooking(id, function (u) { u.checkedInAt = Date.now(); u.checkedInBy = who(); }, " - تسجيل دخول");
    if (ok) toast("✅ اتسجل دخول العميل");
  };
  window.doCheckOut = async function (id) {
    var ok = await patchBooking(id, function (u) { u.checkedOutAt = Date.now(); u.checkedOutBy = who(); u.cleaningNeeded = true; u.cleaningDone = false; }, " - تسجيل خروج");
    if (ok) toast("✅ اتسجل الخروج — الشاليه محتاج تنظيف");
  };
  window.markCleaned = async function (id) {
    var ok = await patchBooking(id, function (u) { u.cleaningDone = true; u.cleaningDoneAt = Date.now(); }, " - تم التنظيف");
    if (ok) toast("✅ الشاليه بقى جاهز");
  };

  /* ---------- booking card: extra buttons + cancel instead of delete ---------- */
  window.pfShowPayReceipt = function (id) {
    var b = findB(id);
    if (!b) return;
    var pays = (b.payments || []).filter(function (p) { return p && p.receipt; });
    if (!pays.length) { toast("مفيش إيصال مرفوع للحجز ده"); return; }
    var p = pays[pays.length - 1];
    pfShowFile({ data: p.receipt, name: p.receiptName, type: p.receiptType }, "إيصال دفعة " + num(p.amount) + " ج.م");
  };

  function decorateCard(h, b) {
    var extra = "";
    var t = todayStr();
    if (b.status !== "cancelled" && manage(b)) {
      if ((Number(b.remaining) || 0) > 0) extra += btn("#16a34a", "💰 تسجيل دفعة", "openPaymentModal('" + b.id + "')");
      if (b.status !== "hold" && b.startDate <= t && !b.checkedInAt) extra += btn("#0ea5e9", "✅ تسجيل دخول", "doCheckIn('" + b.id + "')");
      if (b.checkedInAt && !b.checkedOutAt) extra += btn("#f59e0b", "🚪 تسجيل خروج", "doCheckOut('" + b.id + "')");
      if (b.cleaningNeeded && !b.cleaningDone) extra += btn("#7c3aed", "🧹 تم التنظيف", "markCleaned('" + b.id + "')");
    }
    var paysRcpt = (b.payments || []).filter(function (p) { return p && p.receipt; });
    if (paysRcpt.length) extra += btn("#475569", "📎 إيصال الدفع", "pfShowPayReceipt('" + b.id + "')");
    if (b.status === "cancelled") {
      extra += '<div class="pf-cancel-note">🚫 ملغي — ' + esc(b.cancelReason || "") + ' · ' + esc(b.cancelMoneyState || "") + (b.cancelNote ? ' · ' + esc(b.cancelNote) : "") + '</div>';
    }
    h = h.replace(/<button[^>]*onclick="deleteBookingById\('([^']+)'\)"[^>]*>[\s\S]*?<\/button>/g, function (m, id) {
      if (b.status === "cancelled") return "";
      return btn("#dc2626", "🚫 إلغاء الحجز", "openCancelBookingModal('" + id + "')");
    });
    return h + extra;
  }
  var _card = window.buildBookingCardHTML;
  if (typeof _card === "function") {
    window.buildBookingCardHTML = function (b, photos) {
      var h = _card.apply(this, arguments);
      try { return decorateCard(h, b); } catch (e) { return h; }
    };
  }

  /* ---------- grid: hide cancelled, show cleaning + maintenance ---------- */
  function decorateGrid() {
    var table = $("mainCalendarTable");
    if (!table) return;
    var heads = table.querySelectorAll("thead tr:nth-child(2) th");
    var colOf = {}, i;
    for (i = 0; i < heads.length; i++) colOf[(heads[i].textContent || "").trim()] = i + 2;
    var chalets = appDB.chalets || [];
    var chById = {};
    chalets.forEach(function (c) { chById[c.id] = c.name; });
    var maintIds = {};
    (appDB.maintenanceTickets || []).forEach(function (t) {
      if (t.status === "open" && t.chaletId && t.chaletId !== "office" && t.chaletId !== "other") maintIds[t.chaletId] = true;
    });
    for (i = 0; i < heads.length; i++) {
      var nm = (heads[i].textContent || "").trim();
      var ch = chalets.filter(function (c) { return c.name === nm; })[0];
      if (ch && maintIds[ch.id] && (heads[i].textContent || "").indexOf("🔧") < 0) heads[i].textContent = "🔧 " + nm;
    }
    var rows = table.querySelectorAll("tbody tr");
    var cleaning = (appDB.bookings || []).filter(function (b) { return b.status !== "cancelled" && b.cleaningNeeded && !b.cleaningDone && b.endDate; });
    Array.prototype.forEach.call(rows, function (tr) {
      var d = tr.getAttribute("data-date");
      cleaning.forEach(function (b) {
        if (b.endDate !== d) return;
        var idx = colOf[chById[b.chaletId]];
        if (!idx) return;
        var td = tr.children[idx];
        if (!td || td.querySelector(".pf-clean")) return;
        td.classList.add("pf-clean-cell");
        var s = document.createElement("span");
        s.className = "pf-clean";
        s.textContent = "🧹";
        td.appendChild(s);
      });
      if (Object.keys(maintIds).length) {
        Object.keys(maintIds).forEach(function (cid) {
          var idx2 = colOf[chById[cid]];
          if (!idx2) return;
          var td2 = tr.children[idx2];
          if (!td2 || td2.classList.contains("booked-cell")) return;
          td2.classList.add("pf-maint-cell");
        });
      }
    });
  }
  var _grid = window.renderCalendarGrid;
  if (typeof _grid === "function") {
    window.renderCalendarGrid = function () {
      var all = appDB.bookings || [];
      try { appDB.bookings = all.filter(function (b) { return b.status !== "cancelled"; }); } catch (e) {}
      try { _grid.apply(this, arguments); } finally { try { appDB.bookings = all; } catch (e) {} }
      try { decorateGrid(); } catch (e) { console.warn("pf grid", e); }
    };
  }

  /* ---------- 3) security permits: four states ---------- */
  var _badges = window.permitBadgesHTML;
  if (typeof _badges === "function") {
    window.permitBadgesHTML = function (b) {
      try {
        var uploaded = Number(b.idPhotoCount) > 0;
        var st = b.permitStatus || "";
        var label, bg, fg;
        if (st === "confirmed") { label = "🛡️ الأمن أكد التصريح"; bg = "#dcfce7"; fg = "#166534"; }
        else if (st === "sent") { label = "📤 اتبعت للأمن — مستني تأكيد"; bg = "#dbeafe"; fg = "#1e40af"; }
        else if (uploaded) { label = "✅ جاهز للإرسال للأمن"; bg = "#fef9c3"; fg = "#854d0e"; }
        else { label = "⚠️ البطايق لسه مترفعتش"; bg = "#fee2e2"; fg = "#991b1b"; }
        var extra = b.permitConfirmedBy ? '<small style="display:block;margin-top:4px;color:#166534;font-weight:800;">أكده: ' + esc(b.permitConfirmedBy) + ' · ' + esc(fmtCairo(b.permitConfirmedAt)) + '</small>' : "";
        return '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0;"><span style="padding:4px 8px;border-radius:7px;background:' + bg + ';color:' + fg + ';font-size:12px;font-weight:800;">' + label + '</span></div>' + extra;
      } catch (e) { return _badges.apply(this, arguments); }
    };
  }

  window.confirmPermit = async function (id) {
    var ok = await patchBooking(id, function (u) { u.permitStatus = "confirmed"; u.permitConfirmedAt = Date.now(); u.permitConfirmedBy = who(); }, " - تأكيد الأمن للتصريح");
    if (ok) toast("✅ اتسجل تأكيد الأمن");
    try { renderDailyPermits(); } catch (e) {}
    try { decoratePermits(); } catch (e) {}
  };

  function decoratePermits() {
    var cards = document.querySelectorAll(".permit-card");
    Array.prototype.forEach.call(cards, function (card) {
      if (card.querySelector(".pf-confirm")) return;
      var btns = card.querySelectorAll("button");
      var anchor = null;
      Array.prototype.forEach.call(btns, function (b) {
        var t = b.textContent || "";
        if (t.indexOf("إلغاء الإرسال") >= 0) anchor = b;
      });
      if (!anchor) return;
      var m = /decodeURIComponent\('([^']+)'\)/.exec(anchor.getAttribute("onclick") || "");
      if (!m) return;
      var id = decodeURIComponent(m[1]);
      var nb = document.createElement("button");
      nb.type = "button";
      nb.className = "pf-confirm";
      nb.textContent = "✅ الأمن أكد";
      nb.style.cssText = "background:#166534;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-family:inherit;font-weight:800;cursor:pointer;margin-top:6px;";
      nb.onclick = function () { window.confirmPermit(id); };
      anchor.parentNode.appendChild(nb);
    });
  }

  /* ---------- 10) chalet photos: no logo, no repeated hint ---------- */
  function decorateCatalog() {
    var box = $("catalogCardsContainer") || document.getElementById("viewCatalog") || document;
    if (!box) return;
    var imgs = box.querySelectorAll("img");
    Array.prototype.forEach.call(imgs, function (img) {
      var host = img.parentNode;
      if (!host) return;
      var card = host;
      for (var k = 0; k < 4 && card && card !== box; k++) {
        if ((card.textContent || "").indexOf("0 صور") >= 0) break;
        card = card.parentNode;
      }
      if (!card || card === box) return;
      if ((card.textContent || "").indexOf("0 صور") < 0) return;
      if (card.querySelector(".pf-noimg")) return;
      var ph = document.createElement("div");
      ph.className = "pf-noimg";
      ph.textContent = "مفيش صور لسه";
      ph.style.cssText = "height:130px;display:flex;align-items:center;justify-content:center;background:#f1f5f9;color:#94a3b8;font-weight:800;border-radius:8px;font-size:12px;border:1px dashed #cbd5e1;";
      img.replaceWith(ph);
    });
    Array.prototype.forEach.call(box.querySelectorAll("div"), function (d) {
      if (d.children.length === 0 && (d.textContent || "").indexOf("اضغط لعرض الصور") >= 0) d.textContent = "";
    });
  }

  /* ---------- ledger: mark cancelled bookings ---------- */
  function decorateLedger() {
    (appDB.bookings || []).forEach(function (b) {
      if (b.status !== "cancelled") return;
      var els = document.querySelectorAll('[onclick*="' + b.id + '"]');
      Array.prototype.forEach.call(els, function (el) {
        if (!el || !el.insertBefore || el.querySelector(".pf-cancel-tag")) return;
        var tag = document.createElement("span");
        tag.className = "pf-cancel-tag";
        tag.textContent = "🚫 ملغي";
        tag.style.cssText = "display:inline-block;background:#fee2e2;color:#991b1b;font-size:10px;font-weight:900;border-radius:6px;padding:1px 5px;margin:0 4px;";
        el.insertBefore(tag, el.firstChild);
      });
    });
  }

  /* ---------- 5) treasury: skip cancelled + recalc on filter change ---------- */
  var _treas = window.calculateTreasury;
  if (typeof _treas === "function") {
    window.calculateTreasury = function () {
      var all = appDB.bookings || [];
      try { appDB.bookings = all.filter(function (b) { return b.status !== "cancelled"; }); } catch (e) {}
      try { return _treas.apply(this, arguments); } finally { try { appDB.bookings = all; } catch (e) {} }
    };
  }
  function hookTreasuryFilters() {
    ["tStartDate", "tEndDate", "tFilterByType"].forEach(function (id) {
      var el = $(id);
      if (!el || el.__pfHooked) return;
      el.__pfHooked = true;
      el.addEventListener("change", function () { try { calculateTreasury(); } catch (e) {} });
    });
  }

  /* ---------- 9) notifications: real alerts only ---------- */
  function pruneNotifications() {
    var list = $("notificationsList");
    if (!list) return;
    var removed = 0;
    Array.prototype.forEach.call(list.querySelectorAll("button.notification-item"), function (b) {
      var oc = b.getAttribute("onclick") || "";
      if (oc.indexOf("openAuditNotification") >= 0) { b.remove(); removed++; }
    });
    var left = list.querySelectorAll("button.notification-item").length;
    if (!left) list.innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:20px 5px;">مفيش تنبيهات محتاجة متابعة دلوقتي.</p>';
    var cnt = $("notificationsCount");
    if (cnt) cnt.textContent = String(left);
  }
  var _kpi = window.updateKPIsAndAlerts;
  if (typeof _kpi === "function") {
    window.updateKPIsAndAlerts = function () {
      var r = _kpi.apply(this, arguments);
      try { pruneNotifications(); } catch (e) {}
      try { trimHeader(); } catch (e) {}
      return r;
    };
  }

  /* ---------- 8) header: move the four non-daily buttons to settings ---------- */
  function trimHeader() {
    ["exportToExcelCSV", "downloadEncryptedBackup", "restoreEncryptedBackup", "openChangeMyPasswordModal"].forEach(function (fn) {
      var els = document.querySelectorAll('.btn-hdr[onclick*="' + fn + '"]');
      Array.prototype.forEach.call(els, function (el) { el.style.display = "none"; });
    });
  }

  /* ---------- 11) invoice / payment-receipt attachments (maintenance + payments) ---------- */
  var pfRcpt = {};

  function pfHolder(k) {
    if (!pfRcpt[k]) pfRcpt[k] = { data: "", name: "", type: "" };
    return pfRcpt[k];
  }

  function readImg(file, cb) {
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var max = 900, w = img.width, h = img.height;
          if (w > max || h > max) { var s = Math.min(max / w, max / h); w = Math.round(w * s); h = Math.round(h * s); }
          var c = document.createElement("canvas");
          c.width = w; c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          cb(c.toDataURL("image/jpeg", 0.72));
        } catch (e) { cb(fr.result); }
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  function pfWirePicker(inputId, noteId, key) {
    var el = $(inputId);
    if (!el) return;
    var note = $(noteId);
    var h = pfHolder(key);
    h.data = ""; h.name = ""; h.type = "";
    el.addEventListener("change", function () {
      h.data = ""; h.name = ""; h.type = "";
      var f = this.files && this.files[0];
      if (!f) return;
      function done(data, name, type) {
        if (!data) return;
        if (data.length > 750000) {
          if (note) { note.textContent = "الملف كبير أوي، اختار ملف أصغر (تحت 700 كيلو)."; note.style.color = "#b91c1c"; }
          return;
        }
        h.data = data; h.name = name; h.type = type;
        if (note) { note.textContent = "✅ اتقرأ: " + name; note.style.color = "#0f766e"; }
      }
      if ((f.type || "").indexOf("image/") === 0) {
        readImg(f, function (d) { done(d, f.name, "image"); });
      } else {
        var fr = new FileReader();
        fr.onload = function () { done(fr.result, f.name, f.type || "application/pdf"); };
        fr.readAsDataURL(f);
      }
    });
  }

  function pfBlobUrl(dataUrl) {
    try {
      var parts = dataUrl.split(","), m = parts[0].match(/:(.*?);/), bin = atob(parts[1]);
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return URL.createObjectURL(new Blob([arr], { type: m ? m[1] : "application/octet-stream" }));
    } catch (e) { return dataUrl; }
  }

  function pfShowFile(obj, title) {
    if (!obj || !obj.data) return;
    var old = $("pfReceiptModal"); if (old) old.remove();
    var ov = document.createElement("div");
    ov.id = "pfReceiptModal";
    ov.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.8);z-index:99999;display:flex;align-items:center;justify-content:center;padding:18px;";
    var card = document.createElement("div");
    card.style.cssText = "background:#fff;border-radius:14px;padding:12px;max-width:94vw;box-shadow:0 20px 60px rgba(0,0,0,.45);";
    var bar = document.createElement("div");
    bar.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px;";
    var ttl = document.createElement("b");
    ttl.style.cssText = "font-size:14px;color:#0f172a;";
    ttl.textContent = (title || "فاتورة / إيصال الدفع") + (obj.name ? " — " + obj.name : "");
    var btns = document.createElement("span");
    var dl = document.createElement("a");
    dl.className = "btn-hdr";
    dl.style.cssText = "text-decoration:none;margin-inline-end:6px;";
    dl.textContent = "⬇ تحميل";
    dl.href = obj.data;
    dl.setAttribute("download", (obj.name || "receipt").replace(/[<>"']/g, ""));
    var cl = document.createElement("button");
    cl.className = "btn-hdr"; cl.type = "button"; cl.textContent = "✖ قفل";
    cl.onclick = function () { ov.remove(); };
    btns.appendChild(dl); btns.appendChild(cl);
    bar.appendChild(ttl); bar.appendChild(btns);
    card.appendChild(bar);
    var isImg = (obj.type || "").indexOf("image") === 0 || (obj.data || "").indexOf("data:image") === 0;
    var url = pfBlobUrl(obj.data);
    var body;
    if (isImg) {
      body = document.createElement("img");
      body.style.cssText = "max-width:88vw;max-height:78vh;border-radius:10px;background:#fff;display:block;";
      body.src = url;
    } else {
      body = document.createElement("iframe");
      body.style.cssText = "width:min(860px,90vw);height:78vh;border:0;border-radius:10px;background:#fff;display:block;";
      body.src = url;
    }
    card.appendChild(body);
    ov.appendChild(card);
    ov.addEventListener("click", function (e) { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
  }

  function pfReceiptField(prefix, note) {
    return '<div class="form-group"><label>فاتورة / إيصال الدفع</label>' +
      '<input class="form-control" id="' + prefix + 'Rcpt" type="file" accept="image/*,application/pdf"/>' +
      '<div id="' + prefix + 'RcptNote" style="font-size:11px;color:#64748b;margin-top:3px;line-height:1.6;">' + note + '</div></div>';
  }

  /* --- maintenance form fields --- */
  function injectMaintFields() {
    if ($("pfMaintAssigned")) return;
    var pri = $("maintPriorityInp");
    if (!pri) return;
    var host = pri.closest(".form-group") || pri.parentNode;
    if (!host || !host.parentNode) return;
    var wrap = document.createElement("div");
    wrap.innerHTML =
      '<div class="form-group"><label>المسؤول عن الإصلاح</label><input class="form-control" id="pfMaintAssigned" type="text" placeholder="اسم اللي هيصلح"/></div>' +
      pfReceiptField("pfMaint", "ارفع صورة الفاتورة أو إيصال الدفع، أو ملف PDF.");
    while (wrap.firstChild) host.parentNode.insertBefore(wrap.firstChild, host.nextSibling);
    pfWirePicker("pfMaintRcpt", "pfMaintRcptNote", "maint");
  }

  var _addMaint = window.addMaintenanceTicket;
  if (typeof _addMaint === "function") {
    window.addMaintenanceTicket = async function () {
      var before = (appDB.maintenanceTickets || []).map(function (t) { return t.id; });
      var r = await _addMaint.apply(this, arguments);
      try {
        var created = (appDB.maintenanceTickets || []).filter(function (t) { return before.indexOf(t.id) < 0; })[0];
        var asgEl = $("pfMaintAssigned");
        var rc = pfHolder("maint");
        if (created && (asgEl || rc.data)) {
          created.assignedTo = (asgEl && asgEl.value || "").trim();
          if (rc.data) { created.receipt = rc.data; created.receiptName = rc.name; created.receiptType = rc.type; }
          await saveMaintenanceTicketCloud(created, "تعديل", null);
          if (asgEl) asgEl.value = "";
          var i = $("pfMaintRcpt"); if (i) i.value = "";
          var n = $("pfMaintRcptNote"); if (n) { n.textContent = "ارفع صورة الفاتورة أو إيصال الدفع، أو ملف PDF."; n.style.color = "#64748b"; }
          pfHolder("maint").data = ""; pfHolder("maint").name = ""; pfHolder("maint").type = "";
          try { refreshAllUI(); } catch (e) {}
        }
      } catch (e) { console.warn("pf maint", e); }
      return r;
    };
  }

  var _rmt = window.renderMaintenanceTickets;
  if (typeof _rmt === "function") {
    window.renderMaintenanceTickets = function () {
      _rmt.apply(this, arguments);
      try {
        var box = $("maintTicketsContainer");
        if (!box) return;
        var tickets = appDB.maintenanceTickets || [];
        Array.prototype.forEach.call(box.children, function (el, i) {
          var t = tickets[i];
          if (!t) return;
          if (t.assignedTo && (el.textContent || "").indexOf("هيصلحه") < 0) {
            var d = document.createElement("div");
            d.style.cssText = "font-size:11px;color:#0f766e;font-weight:800;margin-top:3px;";
            d.textContent = "🔧 هيصلحه: " + t.assignedTo;
            el.appendChild(d);
          }
          if (t.receipt && !el.querySelector(".pf-receipt")) {
            el.appendChild(pfReceiptChip({ data: t.receipt, name: t.receiptName, type: t.receiptType }, "فاتورة / إيصال الدفع"));
          }
        });
      } catch (e) { console.warn("pf maint render", e); }
    };
  }

  function pfReceiptChip(obj, title) {
    var box = document.createElement("div");
    box.style.cssText = "margin-top:6px;";
    var chip = document.createElement("div");
    chip.className = "pf-receipt";
    chip.style.cssText = "display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;cursor:pointer;font-size:11px;color:#0f172a;font-weight:800;";
    chip.textContent = "📎 " + (title || "فاتورة / إيصال الدفع") + (obj.name ? ": " + obj.name : "");
    chip.onclick = function () { pfShowFile(obj, title); };
    box.appendChild(chip);
    var isImg = (obj.type || "").indexOf("image") === 0 || (obj.data || "").indexOf("data:image") === 0;
    if (isImg) {
      var im = document.createElement("img");
      im.src = obj.data;
      im.style.cssText = "display:block;width:64px;height:64px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;margin-top:4px;cursor:zoom-in;";
      im.onclick = function () { pfShowFile(obj, title); };
      box.appendChild(im);
    }
    return box;
  }

  /* ---------- view hooks ---------- */
  function afterView(v) {
    if (v === "permits") decoratePermits();
    if (v === "catalog") decorateCatalog();
    if (v === "ledger") decorateLedger();
    if (v === "treasury") hookTreasuryFilters();
    if (v === "maint") injectMaintFields();
  }
  var _switch = window.switchView;
  if (typeof _switch === "function") {
    window.switchView = function (v) {
      var r = _switch.apply(this, arguments);
      try { afterView(v); } catch (e) { console.warn("pf view", e); }
      return r;
    };
  }

  /* ---------- styles ---------- */
  function injectStyles() {
    if ($("pfStyles")) return;
    var st = document.createElement("style");
    st.id = "pfStyles";
    st.textContent =
      ".pf-wrap{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:99999;display:none;align-items:center;justify-content:center;padding:16px;}" +
      ".pf-card{background:#fff;color:#0f172a;border-radius:14px;padding:18px;width:100%;max-width:420px;box-shadow:0 18px 50px rgba(0,0,0,.35);font-family:inherit;}" +
      ".pf-h3{margin:0 0 6px;font-size:16px;font-weight:900;}" +
      ".pf-sub{font-size:12px;color:#475569;margin-bottom:12px;}" +
      ".pf-lb{display:block;font-size:12px;font-weight:800;margin:10px 0 4px;}" +
      ".pf-inp{width:100%;padding:8px 10px;border:1.5px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:13px;background:#fff;color:#0f172a;}" +
      ".pf-actions{display:flex;gap:8px;margin-top:14px;}" +
      ".pf-ok{flex:1;background:#0f766e;color:#fff;border:none;border-radius:9px;padding:10px;font-family:inherit;font-weight:900;cursor:pointer;}" +
      ".pf-no{background:#e2e8f0;color:#0f172a;border:none;border-radius:9px;padding:10px 14px;font-family:inherit;font-weight:800;cursor:pointer;}" +
      ".pf-danger{margin-top:12px;padding-top:10px;border-top:1px dashed #cbd5e1;}" +
      ".pf-danger button{width:100%;background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;border-radius:9px;padding:9px;font-family:inherit;font-weight:800;cursor:pointer;}" +
      ".pf-cancel-note{margin-top:8px;background:#fee2e2;color:#991b1b;border-radius:8px;padding:7px 9px;font-size:11.5px;font-weight:800;}" +
      ".pf-clean-cell{background:#fef3c7 !important;position:relative;}" +
      ".pf-clean{position:absolute;top:0;left:2px;font-size:10px;}" +
      ".pf-maint-cell{background-image:repeating-linear-gradient(45deg,#fee2e2,#fee2e2 6px,#fff 6px,#fff 12px) !important;}" +
      "@media (min-width:901px){" +
      "nav.top-nav-bar{flex-wrap:nowrap !important;gap:2px !important;}" +
      "nav.top-nav-bar .nav-group{flex-wrap:nowrap !important;gap:2px !important;overflow-x:auto;overflow-y:hidden;}" +
      "nav.top-nav-bar .tab-btn{white-space:nowrap !important;flex:0 0 auto !important;padding:4px 6px !important;font-size:10.5px !important;gap:0 !important;}" +
      "nav.top-nav-bar .tab-btn .ui-icon{display:none !important;}" +
      "}" +
      "@media (min-width:1400px){nav.top-nav-bar .tab-btn .ui-icon{display:inline-block !important;width:13px !important;height:13px !important;margin-inline-end:3px !important;}}";
    document.head.appendChild(st);
  }

  /* ---------- boot ---------- */
  function boot() {
    try { injectStyles(); } catch (e) {}
    try { trimHeader(); } catch (e) {}
    try { injectMaintFields(); } catch (e) {}
    try { hookTreasuryFilters(); } catch (e) {}
    try { if (typeof updateKPIsAndAlerts === "function") pruneNotifications(); } catch (e) {}
    try { setInterval(function () { try { decorateCatalog(); } catch (e) {} try { decorateGrid(); } catch (e) {} try { decorateLedger(); } catch (e) {} }, 1500); } catch (e) {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  setTimeout(function () { try { boot(); } catch (e) {} }, 1500);
  setTimeout(function () { try { boot(); } catch (e) {} }, 5000);
})();
