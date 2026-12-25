import React, {useEffect, useRef, useState} from 'react';
import {Platform, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {configureDynamicHtmlRenderer, createCloudflareChallengeError, isAllowedSiteNavigationUrl, isCloudflareChallengeHtml} from './web-extract.mjs';

function buildExtractorScript({isPost, selectorJson, targetUrlJson, postBodyJson, postContentTypeJson}) {
  if (isPost) {
    return `
    (function(){
      if (window.__zyPostInstalled) return;
      window.__zyPostInstalled = true;
      function send(payload){
        if (window.__zyDone) return;
        window.__zyDone = true;
        try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } catch(e){}
      }
      function isChallenge(html, title){
        var s = String(html || '') + ' ' + String(title || '');
        return /challenges\\.cloudflare\\.com|cf_chl_opt|cf-challenge|cf-turnstile|Checking your browser before accessing|Just a moment|Attention Required!?\\s*\\|\\s*Cloudflare/i.test(s);
      }
      function runPost(){
        if (window.__zyPostStarted || window.__zyDone) return;
        if (!document.documentElement) return;
        window.__zyPostStarted = true;
        try {
          var docHtml = document.documentElement ? document.documentElement.outerHTML : '';
          if (isChallenge(docHtml, document.title)) {
            send({ok: false, cloudflare: true, status: 403, url: ${targetUrlJson}});
            return;
          }
          fetch(${targetUrlJson}, {
            method: 'POST',
            credentials: 'include',
            headers: {'Content-Type': ${postContentTypeJson}},
            body: ${postBodyJson}
          }).then(function(resp){
            var status = resp.status;
            var finalUrl = resp.url || ${targetUrlJson};
            var ct = resp.headers && resp.headers.get ? (resp.headers.get('content-type') || '') : '';
            return resp.arrayBuffer().then(function(buf){
              var bytes = new Uint8Array(buf);
              var head = '';
              for (var i = 0; i < Math.min(bytes.length, 1024); i++) head += bytes[i] < 128 ? String.fromCharCode(bytes[i]) : ' ';
              var isGbk = /charset\\s*=\\s*['"]?(?:gbk|gb2312|gb18030)/i.test(ct + ' ' + head);
              var text = '';
              try { text = new TextDecoder(isGbk ? 'gb18030' : 'utf-8').decode(bytes); } catch(e) { text = new TextDecoder('utf-8').decode(bytes); }
              if ((status === 403 || status === 503) && isChallenge(text, '')) {
                send({ok: false, cloudflare: true, status: status, url: finalUrl});
                return;
              }
              if (status >= 400) {
                send({ok: false, error: '请求失败 HTTP ' + status, status: status});
                return;
              }
              send({ok: true, html: text, finalUrl: finalUrl});
            });
          }).catch(function(err){
            send({ok: false, error: String(err && err.message ? err.message : err)});
          });
        } catch(e) {
          send({ok: false, error: String(e && e.message ? e.message : e)});
        }
      }
      window.__zyRunExtract = runPost;
      if (document.readyState === 'interactive' || document.readyState === 'complete') {
        setTimeout(runPost, 120);
      } else {
        document.addEventListener('DOMContentLoaded', function(){ setTimeout(runPost, 120); }, {once: true});
        setTimeout(runPost, 1200);
      }
    })();
    true;
    `;
  }

  return `
  (function(){
    if (window.__zyExtractorInstalled) {
      if (window.__zyRunExtract) window.__zyRunExtract();
      return;
    }
    window.__zyExtractorInstalled = true;
    var sel = ${selectorJson};
    var tries = 0;
    var maxTries = 36;
    var interactiveSince = 0;
    function send(payload){
      if (window.__zyDone) return;
      window.__zyDone = true;
      try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload)); } catch(e){}
    }
    function isVisibleEl(el){
      if (!el) return false;
      try {
        var st = window.getComputedStyle(el);
        return st && st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0' && (el.offsetWidth > 0 || el.offsetHeight > 0);
      } catch(e){ return false; }
    }
    function isChallenge(html, title){
      var s = String(html || '') + ' ' + String(title || '');
      if (/challenges\\.cloudflare\\.com|cf_chl_opt|cf-challenge|cf-turnstile|Checking your browser before accessing|Just a moment|Attention Required!?\\s*\\|\\s*Cloudflare/i.test(s)) return true;
      if (/\/_guard\/probe/i.test(location.pathname || '')) return true;
      var guard = document.querySelector('.front-guard-overlay, .front-guard-panel, #frontGuardTitle, [data-front-guard-canvas]');
      if (isVisibleEl(guard)) return true;
      if (/浏览器验证未完成|请完成安全验证后重试/.test(document.body ? (document.body.innerText || '') : '')) return true;
      return false;
    }
    function snapshot(force){
      if (window.__zyDone) return;
      try {
        var html = document.documentElement ? document.documentElement.outerHTML : '';
        if (!html || html.length < 40) return;
        if (isChallenge(html, document.title)) {
          send({ok: false, cloudflare: true, status: 403, url: location.href || ${targetUrlJson}});
          return;
        }
        if (force) {
          send({ok: true, html: html, finalUrl: location.href || ${targetUrlJson}});
          return;
        }
        var ready = false;
        if (sel) {
          var nodes = [];
          try { nodes = document.querySelectorAll(sel); } catch (selErr) { sel = ''; }
          var textLen = 0;
          for (var i = 0; i < nodes.length; i++) {
            textLen += (nodes[i].innerText || nodes[i].textContent || '').trim().length;
          }
          if (nodes.length > 0 && textLen > 20) ready = true;
          // If the chapter shows a visible VIP paywall panel, return promptly instead of timing out.
          var vipEl = document.getElementById('vipPanel');
          if (!ready && vipEl && !vipEl.classList.contains('is-initially-hidden') && isVisibleEl(vipEl)) {
            ready = true;
          }
        }
        var state = document.readyState;
        var bodyTextLen = document.body ? (document.body.innerText || document.body.textContent || '').trim().length : 0;
        if (!sel && (state === 'interactive' || state === 'complete') && bodyTextLen > 40) {
          if (!interactiveSince) interactiveSince = Date.now();
          // Return promptly once DOM is parsed instead of waiting 15s for hanging ad scripts/images.
          if (state === 'complete' || Date.now() - interactiveSince >= 250) {
            ready = true;
          }
        }
        if (ready || (tries >= maxTries && bodyTextLen > 20)) {
          send({ok: true, html: html, finalUrl: location.href || ${targetUrlJson}});
          return;
        }
      } catch (e) {}
    }
    function poll(){
      if (window.__zyDone) return;
      tries++;
      snapshot(false);
      if (!window.__zyDone && tries < maxTries + 15) {
        setTimeout(poll, 200);
      }
    }
    window.__zyRunExtract = function(){ snapshot(false); };
    window.__zyForceSnapshot = function(){ snapshot(true); };
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(poll, 100); }, {once: true});
    setTimeout(poll, 250);
  })();
  true;
  `;
}

// Off-screen native WebView that renders JS-driven or user-verified book pages using the system's
// real browser cookie jar. Strictly refuses to bypass Cloudflare challenges: if a challenge page is
// encountered, it immediately aborts with CLOUDFLARE_CHALLENGE so the user can verify in a visible UI.
export default function WebPageExtractor() {
  const [job, setJob] = useState(null);
  const webRef = useRef(null);
  const queueRef = useRef([]);
  const activeRef = useRef(null);
  const timerRef = useRef(null);
  const snapshotTimerRef = useRef(null);

  const clearTimers = () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (snapshotTimerRef.current) { clearTimeout(snapshotTimerRef.current); snapshotTimerRef.current = null; }
  };

  const finishJob = (ok, value) => {
    clearTimers();
    const current = activeRef.current;
    activeRef.current = null;
    setJob(null);
    if (current) {
      if (ok) current.resolve(value);
      else current.reject(value);
    }
    if (queueRef.current.length > 0) {
      const next = queueRef.current.shift();
      startJob(next);
    }
  };

  const startJob = next => {
    clearTimers();
    activeRef.current = next;
    setJob(next);
    const totalTimeout = Math.max(8000, next.timeout || 20000);
    // Before rejecting with timeout, force a DOM snapshot in case subresources/ads blocked window.onload.
    snapshotTimerRef.current = setTimeout(() => {
      try {
        webRef.current?.injectJavaScript(`
          (function(){
            if (window.__zyForceSnapshot) { window.__zyForceSnapshot(); return; }
            try {
              var html = document.documentElement ? document.documentElement.outerHTML : '';
              if (html && html.length > 80 && window.ReactNativeWebView) {
                window.ReactNativeWebView.postMessage(JSON.stringify({ok: true, html: html, finalUrl: location.href || ''}));
              }
            } catch(e){}
          })();
          true;
        `);
      } catch {}
    }, Math.max(4000, totalTimeout - 2500));

    timerRef.current = setTimeout(() => {
      finishJob(false, new Error('页面动态渲染超时，请稍后重试'));
    }, totalTimeout);
  };

  useEffect(() => {
    if (Platform.OS === 'web') {
      configureDynamicHtmlRenderer(null);
      return;
    }
    configureDynamicHtmlRenderer((url, {
      waitSelector = '',
      timeout = 20000,
      userAgent = '',
      method = 'GET',
      body = '',
      headers = {}
    } = {}) => {
      return new Promise((resolve, reject) => {
        const entry = {
          id: Date.now() + '-' + Math.random(),
          url,
          waitSelector,
          timeout,
          userAgent,
          method: String(method || 'GET').toUpperCase(),
          body: body ? String(body) : '',
          headers: headers && typeof headers === 'object' ? headers : {},
          resolve,
          reject
        };
        if (activeRef.current) queueRef.current.push(entry);
        else startJob(entry);
      });
    });
    return () => {
      configureDynamicHtmlRenderer(null);
      clearTimers();
      if (activeRef.current) activeRef.current.reject(new Error('渲染已取消'));
      queueRef.current.forEach(item => item.reject(new Error('渲染已取消')));
      queueRef.current = [];
      activeRef.current = null;
    };
  }, []);

  if (Platform.OS === 'web' || !job) return null;

  const isPost = job.method === 'POST';
  let loadUri = job.url;
  if (isPost) {
    try { loadUri = new URL(job.url).origin + '/'; } catch { loadUri = job.url; }
  }

  const extractorScript = buildExtractorScript({
    isPost,
    selectorJson: JSON.stringify(job.waitSelector || ''),
    targetUrlJson: JSON.stringify(job.url || ''),
    postBodyJson: JSON.stringify(job.body || ''),
    postContentTypeJson: JSON.stringify(
      job.headers?.['Content-Type'] || job.headers?.['content-type'] || 'application/x-www-form-urlencoded'
    )
  });

  return (
    // Keep a realistic off-screen box with opacity 0.01 (never 1x1 opacity:0) so iOS WKWebView & Android WebView
    // never suspend JS timers or defer DOM rendering.
    <View pointerEvents="none" style={{position: 'absolute', left: -400, top: -700, width: 360, height: 640, opacity: 0.01, overflow: 'hidden'}}>
      <WebView
        ref={webRef}
        key={job.id}
        source={{uri: loadUri}}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={req => isAllowedSiteNavigationUrl(req?.url, job.url, {isTopFrame: req?.isTopFrame !== false})}
        userAgent={job.userAgent || undefined}
        javaScriptEnabled
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        domStorageEnabled
        cacheEnabled
        useSharedProcessPool
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        contentMode="mobile"
        injectedJavaScriptBeforeContentLoaded={extractorScript}
        injectedJavaScript={extractorScript}
        onLoadProgress={event => {
          const progress = event?.nativeEvent?.progress || 0;
          if (progress >= 0.45) {
            webRef.current?.injectJavaScript(extractorScript);
          }
        }}
        onLoadEnd={() => {
          webRef.current?.injectJavaScript(extractorScript);
        }}
        onMessage={event => {
          try {
            const msg = JSON.parse(event.nativeEvent.data);
            if (msg?.cloudflare) {
              finishJob(false, createCloudflareChallengeError(msg.url || job.url, msg.status || 403));
              return;
            }
            if (msg?.ok && typeof msg.html === 'string') {
              if (isCloudflareChallengeHtml(msg.html)) {
                finishJob(false, createCloudflareChallengeError(msg.finalUrl || job.url, 403));
                return;
              }
              finishJob(true, {html: msg.html, finalUrl: msg.finalUrl || job.url});
              return;
            }
            if (msg && msg.ok === false) {
              finishJob(false, new Error(msg.error || '页面加载失败'));
            }
          } catch {}
        }}
        onHttpError={event => {
          const code = event?.nativeEvent?.statusCode;
          const errUrl = event?.nativeEvent?.url || job.url;
          if (code === 429) {
            finishJob(false, new Error('站点请求过于频繁（HTTP 429），请稍等几秒再试'));
          } else if (code === 403 || code === 503) {
            finishJob(false, createCloudflareChallengeError(errUrl, code));
          } else if (code >= 400) {
            finishJob(false, new Error('请求失败 HTTP ' + code));
          }
        }}
        onError={event => {
          finishJob(false, new Error(event?.nativeEvent?.description || '网页加载失败'));
        }}
      />
    </View>
  );
}
