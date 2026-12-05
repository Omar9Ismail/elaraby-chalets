/* Elaraby Pro: admin password reset (random one-time temporary password) + forced change at first login */
(function () {
  var RESET_URL = 'https://script.google.com/macros/s/AKfycby6lLScR2AIrGioml0ZAoeI3Hg0uTV4IL4l1h4IYM7nvSKGbsz76b8dRi-d08bYfLxyeA/exec';
  var ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

  function genPw() {
    var b = new Uint32Array(12), o = '';
    crypto.getRandomValues(b);
    for (var i = 0; i < b.length; i++) o += ALPHA[b[i] % ALPHA.length];
    return o;
  }

  function overlay(html) {
    var el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:20000;background:rgba(7,19,33,.75);display:flex;align-items:center;justify-content:center;padding:18px;';
    el.innerHTML = '<div style="background:var(--bg-surface,#fff);color:var(--text-main,#111);border-radius:14px;padding:22px;width:min(420px,100%);box-shadow:0 20px 60px rgba(0,0,0,.4);text-align:right;line-height:1.9;">' + html + '</div>';
    document.body.appendChild(el);
    return el;
  }

  function showTempPassword(u, pw, warn) {
    var el = overlay(
      '<b style="font-size:16px;color:var(--primary,#0f766e);">🔑 باسورد مؤقت لـ ' + (u.fullName || u.username).replace(/</g, '&lt;') + '</b>' +
      '<p style="font-size:13px;margin:8px 0;">ابعته للموظف دلوقتي. مش هيظهر تاني، وهيتجبر يغيره أول ما يدخل.</p>' +
      (warn ? '<p style="font-size:12px;color:#b45309;">' + warn + '</p>' : '') +
      '<div dir="ltr" style="font-size:18px;font-weight:800;letter-spacing:1px;background:var(--bg-subtle,#f1f5f9);padding:10px;border-radius:8px;text-align:center;user-select:all;"></div>' +
      '<div style="display:flex;gap:8px;margin-top:12px;"><button type="button" class="btn-submit" data-act="copy" style="flex:1;margin:0;">📋 نسخ</button><button type="button" class="btn-hdr" data-act="close" style="flex:1;background:#475569;justify-content:center;">إغلاق</button></div>'
    );
    var line = u.username + ' / ' + pw;
    el.querySelector('div[dir=ltr]').textContent = line;
    el.querySelector('[data-act=copy]').onclick = function () {
      var box = el.querySelector('div[dir=ltr]');
      var done = function () { if (typeof showToast === 'function') showToast('✅ اتنسخ'); };
      var manual = function () {
        try {
          var r = document.createRange(); r.selectNodeContents(box);
          var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
          if (document.execCommand('copy')) { done(); return; }
        } catch (e) {}
        if (typeof showToast === 'function') showToast('اختار النص وانسخه يدوي');
      };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(line).then(done, manual);
        } else manual();
      } catch (e) { manual(); }
    };
    el.querySelector('[data-act=close]').onclick = function () {
      el.querySelector('div[dir=ltr]').textContent = '';
      el.remove();
      line = null;
    };
  }

  var busy = false;
  window.relinkUserAuth = async function (i) {
    if (!isAdminSession() || busy) return;
    var u = appDB.users[i];
    if (!u || !u.authUid) { alert('الحساب ده مش مربوط بحساب دخول'); return; }
    var me = firebase.auth().currentUser;
    if (me && me.uid === u.authUid) { alert('ده حسابك. استخدم زر تغيير الباسورد.'); return; }
    if (!confirm('تجديد باسورد ' + (u.fullName || u.username) + '؟\nهيطلع باسورد مؤقت عشوائي مرة واحدة، والباسورد القديم هيتلغي.')) return;
    busy = true;
    try {
      var pw = genPw();
      var tok = await me.getIdToken(true);
      var res = await fetch(RESET_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ mode: 'resetPassword', idToken: tok, targetUid: u.authUid, newPassword: pw })
      });
      var j = await res.json();
      if (!j || j.ok !== true) {
        var m = { forbidden: 'الصلاحية دي للمدير بس.', auth: 'سجل دخول تاني وجرب.', notfound: 'المستخدم مش موجود.', self: 'ده حسابك. استخدم زر تغيير الباسورد.' }[j && j.error] || 'التجديد فشل. جرب تاني.';
        alert('❌ ' + m);
        return;
      }
      var warn = '';
      try { await dbWrite('/elaraby_private_users/' + u.authUid + '/mustChangePassword', true, 'PUT'); }
      catch (e) { warn = 'تنبيه: الباسورد اتغير بس علامة الإجبار على التغيير ما اتحفظتش.'; }
      try { await logAuditAction('تجديد باسورد ' + u.username + '، باسورد مؤقت من غير تخزينه'); } catch (e) {}
      showTempPassword(u, pw, warn);
    } catch (e) {
      alert('❌ مفيش اتصال. جرب تاني.');
    } finally { busy = false; }
  };

  function showForceChange() {
    if (document.getElementById('forcePassOverlay')) return;
    var el = overlay(
      '<b style="font-size:16px;color:var(--primary,#0f766e);">🔑 لازم تغيّر الباسورد</b>' +
      '<p style="font-size:13px;margin:8px 0;">ده دخول بباسورد مؤقت. اختار باسورد جديد خاص بيك عشان تكمل.</p>' +
      '<label style="font-size:12px;">الباسورد الجديد (6 حروف أو أرقام على الأقل)</label><input class="form-control" dir="ltr" id="fpNew" type="password" autocomplete="new-password"/>' +
      '<label style="font-size:12px;margin-top:8px;display:block;">أكد الباسورد الجديد</label><input class="form-control" dir="ltr" id="fpConf" type="password" autocomplete="new-password"/>' +
      '<p id="fpErr" style="color:#dc2626;font-size:12px;min-height:18px;margin:6px 0;"></p>' +
      '<div style="display:flex;gap:8px;"><button type="button" class="btn-submit" id="fpSave" style="flex:2;margin:0;">✅ حفظ</button><button type="button" class="btn-hdr" id="fpOut" style="flex:1;background:#475569;justify-content:center;">خروج</button></div>'
    );
    el.id = 'forcePassOverlay';
    var err = function (t) { el.querySelector('#fpErr').textContent = t; };
    el.querySelector('#fpOut').onclick = function () { handleLogout(); };
    el.querySelector('#fpSave').onclick = async function () {
      var n = el.querySelector('#fpNew').value, c = el.querySelector('#fpConf').value;
      err('');
      if (n.length < 6) { err('الباسورد الجديد لازم 6 حروف أو أرقام على الأقل.'); return; }
      if (n !== c) { err('الباسورد الجديد والتأكيد مش زي بعض.'); return; }
      var au = firebase.auth().currentUser;
      if (!au) { err('سجل دخول تاني وجرب.'); return; }
      var btn = el.querySelector('#fpSave'); btn.disabled = true;
      try {
        await au.updatePassword(n);
        try { await dbWrite('/elaraby_private_users/' + au.uid + '/mustChangePassword', false, 'PUT'); } catch (e) {}
        try { await logAuditAction('تغيير كلمة مرور الحساب بعد الباسورد المؤقت، من غير تخزينها'); } catch (e) {}
        el.remove();
        if (typeof showToast === 'function') showToast('✅ اتغير الباسورد. أهلا بيك');
      } catch (e) {
        err(e && e.code === 'auth/requires-recent-login' ? 'اخرج وادخل تاني بالباسورد المؤقت وجرب.' : e && e.code === 'auth/weak-password' ? 'الباسورد ضعيف، خليه 6 حروف على الأقل.' : 'حصلت مشكلة، جرب تاني.');
        btn.disabled = false;
      }
    };
  }

  async function checkForce() {
    try {
      var au = firebase.auth().currentUser;
      if (!au) return;
      var v = await dbRead('/elaraby_private_users/' + au.uid + '/mustChangePassword');
      if (v === true) showForceChange();
    } catch (e) {}
  }

  var origEnter = window.enterApp;
  window.enterApp = function (found) {
    var r = origEnter.apply(this, arguments);
    checkForce();
    return r;
  };

  // relabel the old "update UID" button as the reset button
  function relabel() {
    document.querySelectorAll('button[onclick^="relinkUserAuth"]').forEach(function (b) {
      if (b.dataset.rs) return;
      b.dataset.rs = '1';
      b.textContent = '🔑 رسيت';
      b.title = 'باسورد مؤقت عشوائي مرة واحدة';
    });
  }
  new MutationObserver(relabel).observe(document.body, { childList: true, subtree: true });
  relabel();
})();
