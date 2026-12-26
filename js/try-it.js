/**
 * Stika "Try It Yourself" Demo
 * 3-step wizard: Design Campaign → Preview Dashboard → Submit Campaign
 */
const StikaDemo = (() => {
  // ── State ──────────────────────────────────────────────────────────
  function resolveUrlBase(windowKey, localUrl, prodUrl) {
    if (typeof window !== 'undefined' && window[windowKey]) {
      return String(window[windowKey]).replace(/\/$/, '');
    }
    if (
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ) {
      return localUrl;
    }
    return prodUrl;
  }

  function getApiBase() {
    return resolveUrlBase('STIKA_API_BASE', 'http://localhost:8000/api/v1', 'https://bold.stika.ng/api/v1');
  }

  function getClientPortalBase() {
    return resolveUrlBase('STIKA_CLIENT_PORTAL_URL', 'http://localhost:3000', 'https://ad.stika.ng');
  }

  const LOCATIONS = [
    { name: 'Kaduna Central', lat: 10.5105, lng: 7.4165, city: 'Kaduna' },
    { name: 'Rigasa, Kaduna', lat: 10.5410, lng: 7.3750, city: 'Kaduna' },
    { name: 'Zaria', lat: 11.0801, lng: 7.7069, city: 'Zaria' },
    { name: 'Barnawa, Kaduna', lat: 10.4833, lng: 7.4333, city: 'Kaduna' },
    { name: 'Kano City', lat: 12.0022, lng: 8.5920, city: 'Kano' },
    { name: 'Sabon Gari, Kano', lat: 11.9700, lng: 8.5300, city: 'Kano' },
    { name: 'Abuja Central', lat: 9.0579, lng: 7.4951, city: 'Abuja' },
    { name: 'Wuse, Abuja', lat: 9.0726, lng: 7.4892, city: 'Abuja' },
    { name: 'Garki, Abuja', lat: 9.0380, lng: 7.4900, city: 'Abuja' },
    { name: 'Maitama, Abuja', lat: 9.0890, lng: 7.4950, city: 'Abuja' },
  ];

  const CAMPAIGN_TYPES = [
    { value: 'brand_awareness', label: 'Brand Awareness' },
    { value: 'product_launch', label: 'Product Launch' },
    { value: 'promotional', label: 'Promotional' },
    { value: 'event', label: 'Event' },
    { value: 'seasonal', label: 'Seasonal' },
  ];

  const DEFAULT_MIN_TRICYCLES = 20;
  let minTricycles = DEFAULT_MIN_TRICYCLES;
  const MAX_TRICYCLES = 9000;

  function clampTricycles(val) {
    const parsed = Math.floor(Number(val));
    if (!Number.isFinite(parsed) || parsed <= 0) return minTricycles;
    return Math.min(MAX_TRICYCLES, Math.max(minTricycles, parsed));
  }

  let state = {
    step: 1,
    campaign: {
      name: '',
      type: 'brand_awareness',
      location_name: 'Kaduna Central',
      lat: 10.5105,
      lng: 7.4165,
      radius_meters: 5000,
      duration_days: 30,
      tricycles: 25,
      rate_type: 'fixed_daily',
      rate_amount: 500,
      verifications: 1,
      sticker_preview: null,
      include_printing: true,
      sticker_size: 'medium',
    },
    contact: { full_name: '', email: '', phone: '', message: '', messageManuallyEdited: false },
    submitting: false,
    error: '',
    verifying: false, // For CV simulation
    feeRates: {
      loaded: false,
      stikaServiceFeeRate: 0,
      agencyFeeRate: 0,
      verificationFee: 200,
      stickerPrices: { small: 1000, medium: 2000, large: 4000 },
    },
  };

  function getVerificationPrice() {
    if (state.feeRates.loaded && Number.isFinite(state.feeRates.verificationFee)) {
      return Math.max(0, state.feeRates.verificationFee);
    }
    return 200; // Default ₦200 per verification unless updated by admin
  }

  function getStickerPrices() {
    const src = (state.feeRates && state.feeRates.stickerPrices) || {};
    const pick = (v, fb) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fb);
    return {
      small: pick(src.small, 1000),
      medium: pick(src.medium, 2000),
      large: pick(src.large, 4000),
    };
  }

  // Leaflet references
  let map = null, marker = null, circle = null, miniMap = null, miniCircle = null;
  let leafletLoaded = false;

  // ── Budget calculation (mirrors web app logic) ─────────────────────
  function calcBudget() {
    const c = state.campaign;
    const avg = clampTricycles(c.tricycles);

    // Calculate core ads cost (Base Cost)
    let adsCost = 0;
    if (c.rate_type === 'per_hour') {
      adsCost = c.duration_days * c.rate_amount * avg * 10;
    } else {
      adsCost = c.rate_amount * avg * c.duration_days;
    }

    // Dynamic Stika Service Fee + Agency Fee resolved from backend defaults
    const stikaRate = state.feeRates.loaded ? state.feeRates.stikaServiceFeeRate : 0;
    const agencyRate = state.feeRates.loaded ? state.feeRates.agencyFeeRate : 0;
    const stikaServiceFee = Math.round(adsCost * (stikaRate / 100));
    const agencyFee = Math.round(adsCost * (agencyRate / 100));
    const commission = stikaServiceFee + agencyFee;

    // Verifications
    const vPrice = getVerificationPrice();
    const vTotal = (c.rate_type === 'fixed_daily') ? (vPrice * c.verifications * avg) : 0;

    // Stickers
    const stickerPrices = getStickerPrices();
    const unitSticker = stickerPrices[c.sticker_size] ?? stickerPrices.medium;
    const stickerTotal = c.include_printing ? (unitSticker * avg) : 0;

    // Total sum
    const totalBase = adsCost + vTotal + stickerTotal;
    const grandTotal = totalBase + commission;

    return {
      base: totalBase,
      adsCost: adsCost,
      verificationsCost: vTotal,
      stickersCost: stickerTotal,
      stikaServiceFee: stikaServiceFee,
      agencyFee: agencyFee,
      stikaServiceFeeRate: stikaRate,
      agencyFeeRate: agencyRate,
      commission: commission,
      total: grandTotal
    };
  }

  function formatBudgetBreakdownText(b) {
    const stikaLabel = state.feeRates.loaded
      ? `Stika Service Fee (${b.stikaServiceFeeRate}%)`
      : 'Stika Service Fee';
    const agencyLabel = state.feeRates.loaded
      ? `Agency Fee (${b.agencyFeeRate}%)`
      : 'Agency Fee';
    let brkText = `Ads: ${fmtMoney(b.adsCost)}`;
    if (b.verificationsCost > 0) brkText += ` + Verifications: ${fmtMoney(b.verificationsCost)}`;
    if (b.stickersCost > 0) brkText += ` + Stickers: ${fmtMoney(b.stickersCost)}`;
    brkText += ` + ${stikaLabel}: ${fmtMoney(b.stikaServiceFee)}`;
    brkText += ` + ${agencyLabel}: ${fmtMoney(b.agencyFee)}`;
    return brkText;
  }

  function loadFeeDefaults() {
    if (typeof fetch !== 'function') return Promise.resolve();
    return fetch(`${getApiBase()}/campaigns/fee-defaults/`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!data || !data.success) return;
        const stikaRate = Number(data.default_stika_service_fee_rate);
        const agencyRate = Number(data.default_agency_fee_rate);
        const verifFee = Number(data.default_verification_fee);
        const serverMinRiders = Number(data.min_riders_per_geofence);
        if (Number.isFinite(serverMinRiders) && serverMinRiders >= 1) {
          minTricycles = Math.min(MAX_TRICYCLES, Math.floor(serverMinRiders));
        } else if (data.debug_mode === true) {
          minTricycles = 1;
        } else {
          minTricycles = DEFAULT_MIN_TRICYCLES;
        }
        const rawStickerPrices = data.sticker_prices && typeof data.sticker_prices === 'object' ? data.sticker_prices : {};
        const pickSticker = (raw, fallback) => {
          const num = Number(raw);
          return Number.isFinite(num) && num >= 0 ? num : fallback;
        };
        state.feeRates = {
          loaded: true,
          stikaServiceFeeRate: Number.isFinite(stikaRate) ? Math.max(0, stikaRate) : 0,
          agencyFeeRate: Number.isFinite(agencyRate) ? Math.max(0, agencyRate) : 0,
          verificationFee: Number.isFinite(verifFee) ? Math.max(0, verifFee) : 200,
          stickerPrices: {
            small: pickSticker(rawStickerPrices.small ?? data.default_small_sticker_price, 1000),
            medium: pickSticker(rawStickerPrices.medium ?? data.default_medium_sticker_price, 2000),
            large: pickSticker(rawStickerPrices.large ?? data.default_large_sticker_price, 4000),
          },
        };
        const printingSizesEl = document.getElementById('demo-printing-sizes');
        if (printingSizesEl && state.campaign.include_printing) {
          printingSizesEl.innerHTML = '';
          printingSizesEl.appendChild(renderStickerPreviews(state.campaign.sticker_preview));
        }
        const tricyclesInp = document.getElementById('demo-tricycles-input');
        if (tricyclesInp) {
          tricyclesInp.min = String(minTricycles);
        }
        const tricyclesCaption = document.getElementById('demo-tricycles-caption');
        if (tricyclesCaption) {
          tricyclesCaption.textContent = `Minimum: ${minTricycles} · Maximum: ${MAX_TRICYCLES.toLocaleString()}`;
        }
        updateBudgetDisplay();
        if (state.step === 2) {
          refreshStep2Economics();
        } else if (state.step === 3) {
          const estEl = document.getElementById('demo-handoff-est-total');
          if (estEl) estEl.textContent = fmtMoney(calcBudget().total);
        }
      })
      .catch(() => {
        // Leave feeRates.loaded false when endpoint is unreachable
      });
  }

  function budgetBreakdown() {
    const c = state.campaign;
    const avg = Math.ceil((minTricycles + clampTricycles(c.tricycles)) / 2);
    if (c.rate_type === 'per_hour') {
      return `${c.duration_days} days x \u20A6${c.rate_amount}/hr x ${avg} tricycles x 10 hrs`;
    }
    return `\u20A6${c.rate_amount}/day x ${avg} tricycles x ${c.duration_days} days`;
  }

  function fmtMoney(n) {
    return '\u20A6' + Number(n).toLocaleString('en-NG');
  }

  // ── Leaflet loader ─────────────────────────────────────────────────
  function loadLeaflet() {
    return new Promise((resolve, reject) => {
      if (window.L) { leafletLoaded = true; resolve(); return; }
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      css.crossOrigin = '';
      document.head.appendChild(css);

      const js = document.createElement('script');
      js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      js.crossOrigin = '';
      js.async = true;
      js.onload = () => { leafletLoaded = true; resolve(); };
      js.onerror = () => reject(new Error('Failed to load map'));
      document.head.appendChild(js);
    });
  }

  // ── Map helpers ────────────────────────────────────────────────────
  function initMap(containerId) {
    if (!window.L) return;
    const el = document.getElementById(containerId);
    if (!el || el._leaflet_id) return; // already initialised
    const c = state.campaign;
    map = L.map(el).setView([c.lat, c.lng], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);
    marker = L.marker([c.lat, c.lng], { draggable: true }).addTo(map);
    circle = L.circle([c.lat, c.lng], {
      radius: c.radius_meters,
      color: '#8b5cf6', fillColor: '#8b5cf6', fillOpacity: 0.18
    }).addTo(map);

    marker.on('dragend', e => {
      const p = e.target.getLatLng();
      state.campaign.lat = p.lat;
      state.campaign.lng = p.lng;
      state.campaign.location_name = `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;
      circle.setLatLng(p);
      clearActiveLocation();
    });
    map.on('click', e => {
      marker.setLatLng(e.latlng);
      circle.setLatLng(e.latlng);
      state.campaign.lat = e.latlng.lat;
      state.campaign.lng = e.latlng.lng;
      state.campaign.location_name = `${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)}`;
      clearActiveLocation();
    });
    setTimeout(() => map.invalidateSize(), 200);
  }

  function updateMapView() {
    if (!map) return;
    const c = state.campaign;
    map.setView([c.lat, c.lng], 12);
    marker.setLatLng([c.lat, c.lng]);
    circle.setLatLng([c.lat, c.lng]);
    circle.setRadius(c.radius_meters);
  }

  function clearActiveLocation() {
    document.querySelectorAll('.demo-loc-btn').forEach(b => b.classList.remove('active'));
  }

  function initMiniMap(containerId) {
    if (!window.L) return;
    const el = document.getElementById(containerId);
    if (!el || el._leaflet_id) return;
    const c = state.campaign;
    miniMap = L.map(el, { zoomControl: false, dragging: false, scrollWheelZoom: false, attributionControl: false })
      .setView([c.lat, c.lng], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(miniMap);
    L.marker([c.lat, c.lng]).addTo(miniMap);
    miniCircle = L.circle([c.lat, c.lng], {
      radius: c.radius_meters,
      color: '#8b5cf6', fillColor: '#8b5cf6', fillOpacity: 0.18
    }).addTo(miniMap);
    setTimeout(() => miniMap.invalidateSize(), 200);
  }

  // ── Render helpers ─────────────────────────────────────────────────
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'className') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
      else node.setAttribute(k, v);
    });
    children.flat().forEach(c => {
      if (c == null) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function renderStickerPreviews(imgSrc) {
    const tray = el('div', { className: 'demo-sticker-tray' });

    const prices = getStickerPrices();
    const hints = { small: '1/3 rear cover', medium: '2/3 rear cover', large: 'Full rear cover' };
    const shortTag = { small: '1/3', medium: '2/3', large: 'Full' };

    ['small', 'medium', 'large'].forEach(size => {
      const isSelected = state.campaign.sticker_size === size;
      const stickerBox = imgSrc
        ? el('div', { className: `demo-trike-sticker ${size} has-art` },
            el('img', { src: imgSrc, alt: `${size} sticker preview` })
          )
        : el('div', { className: `demo-trike-sticker ${size} no-art` },
            el('span', null, shortTag[size])
          );

      const card = el('div', {
        className: `demo-sticker-card ${size}${isSelected ? ' selected' : ''}`,
        onClick: (e) => {
          e.stopPropagation(); // Don't trigger the upload zone click
          state.campaign.sticker_size = size;
          const printingContainer = document.getElementById('demo-printing-sizes');
          if (printingContainer) {
            printingContainer.innerHTML = '';
            printingContainer.appendChild(renderStickerPreviews(state.campaign.sticker_preview));
          }
          updateBudgetDisplay(); // Update budget when size changes
        }
      },
        el('div', { className: 'label' }, size),
        el('div', { className: 'preview-wrap' },
          el('div', { className: 'demo-trike-stage' },
            el('img', { src: 'images/tricycle-rear.jpg', alt: 'Tricycle upper rear cover', className: 'demo-trike-base' }),
            el('div', { className: 'demo-trike-canopy' }, stickerBox)
          )
        ),
        el('div', { style: 'font-size: 0.72rem; font-weight: 700; color: #6d28d9; margin-top: 6px;' }, fmtMoney(prices[size])),
        el('div', { style: 'font-size: 0.68rem; color: #6b7280;' }, hints[size]),
        el('div', { className: 'check' }, isSelected ? '\u2713' : '')
      );
      tray.appendChild(card);
    });

    return tray;
  }

  // ── Step progress bar ──────────────────────────────────────────────
  function renderProgress() {
    const s = state.step;
    return el('div', { className: 'demo-steps' },
      ...[1, 2, 3].flatMap((n, i) => {
        const parts = [];
        const cls = n < s ? 'demo-step-dot done' : n === s ? 'demo-step-dot active' : 'demo-step-dot';
        parts.push(el('div', { className: cls }, n < s ? '\u2713' : String(n)));
        if (i < 2) parts.push(el('div', { className: 'demo-step-line' + (n < s ? ' done' : '') }));
        return parts;
      })
    );
  }

  // ── Step 1: Design Campaign ────────────────────────────────────────
  function renderStep1() {
    const c = state.campaign;
    const wrap = el('div', null);

    // Campaign name
    wrap.appendChild(field('Campaign Name', () => {
      const inp = el('input', { className: 'demo-input', placeholder: 'e.g. My First Campaign', value: c.name });
      inp.addEventListener('input', e => { c.name = e.target.value; });
      return inp;
    }));

    // Campaign type
    wrap.appendChild(field('Campaign Type', () => {
      const sel = el('select', { className: 'demo-select' });
      CAMPAIGN_TYPES.forEach(t => {
        const opt = el('option', { value: t.value }, t.label);
        if (t.value === c.type) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.addEventListener('change', e => { c.type = e.target.value; });
      return sel;
    }));

    // Quick-select locations
    wrap.appendChild(el('div', { className: 'demo-field' },
      el('label', { className: 'demo-label' }, 'Quick Select Location'),
      el('div', { className: 'demo-locations' },
        ...LOCATIONS.map(loc => {
          const btn = el('button', {
            className: 'demo-loc-btn' + (loc.name === c.location_name ? ' active' : ''),
            onClick: () => {
              c.lat = loc.lat; c.lng = loc.lng; c.location_name = loc.name;
              updateMapView();
              document.querySelectorAll('.demo-loc-btn').forEach(b => b.classList.remove('active'));
              btn.classList.add('active');
              updateBudgetDisplay();
            }
          }, loc.name);
          return btn;
        })
      )
    ));

    // Map
    wrap.appendChild(el('div', { className: 'demo-field' },
      el('label', { className: 'demo-label' }, 'Geofence Area (click map or drag marker)'),
      el('div', { id: 'demo-map', className: 'demo-map' })
    ));

    // Radius
    wrap.appendChild(el('div', { className: 'demo-field' },
      el('label', { className: 'demo-label' }, 'Radius'),
      el('div', { className: 'demo-radius-ctrl' },
        el('button', { className: 'demo-radius-btn', onClick: () => { c.radius_meters = Math.max(2000, c.radius_meters - 1000); updateMapView(); updateRadiusLabel(); } }, '\u2212'),
        el('span', { id: 'demo-radius-label', style: 'min-width:80px;text-align:center;font-weight:600;' },
          (c.radius_meters / 1000).toFixed(1) + ' km'),
        el('button', { className: 'demo-radius-btn', onClick: () => { c.radius_meters = Math.min(50000, c.radius_meters + 1000); updateMapView(); updateRadiusLabel(); } }, '+')
      ),
      el('div', { className: 'demo-caption' }, 'Minimum: 2.0 km')
    ));

    // Duration + Tricycles row
    wrap.appendChild(el('div', { className: 'demo-row' },
      field('Duration (days)', () => {
        const inp = el('input', { className: 'demo-input', type: 'number', min: '7', value: String(c.duration_days) });
        inp.addEventListener('input', e => { c.duration_days = Math.max(7, parseInt(e.target.value) || 7); updateBudgetDisplay(); });
        return inp;
      }, null, 'Minimum: 7 days'),
      field('Number of Tricycles', () => {
        const inp = el('input', {
          className: 'demo-input',
          id: 'demo-tricycles-input',
          type: 'number',
          min: String(minTricycles),
          max: String(MAX_TRICYCLES),
          value: String(c.tricycles),
        });
        inp.addEventListener('input', e => {
          const raw = parseInt(e.target.value, 10);
          if (Number.isFinite(raw) && raw > MAX_TRICYCLES) {
            c.tricycles = MAX_TRICYCLES;
            e.target.value = String(MAX_TRICYCLES);
          } else {
            c.tricycles = clampTricycles(raw);
          }
          updateBudgetDisplay();
        });
        inp.addEventListener('blur', e => {
          c.tricycles = clampTricycles(e.target.value);
          e.target.value = String(c.tricycles);
          updateBudgetDisplay();
        });
        return inp;
      }, null, `Minimum: ${minTricycles} · Maximum: ${MAX_TRICYCLES.toLocaleString()}`, 'demo-tricycles-caption')
    ));

    // Rate type (hidden — locked to Fixed Daily until hourly is enabled in next version) + rate amount & verifications row
    c.rate_type = 'fixed_daily';
    const rateTypeField = field('Rate Type', () => {
      const sel = el('select', { className: 'demo-select' });
      [['fixed_daily', 'Fixed Daily Rate'], ['per_hour', 'Per Hour']].forEach(([v, l]) => {
        const opt = el('option', { value: v }, l);
        if (v === c.rate_type) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.addEventListener('change', e => {
        c.rate_type = e.target.value;
        c.rate_amount = e.target.value === 'per_hour' ? 50 : 500;
        const rateInp = document.getElementById('demo-rate-input');
        if (rateInp) rateInp.value = c.rate_amount;
        const rateLabel = document.getElementById('demo-rate-label');
        if (rateLabel) rateLabel.textContent = c.rate_type === 'per_hour' ? 'Rate per Hour (\u20A6)' : 'Daily Rate (\u20A6)';

        const rateCaption = document.getElementById('demo-rate-caption');
        if (rateCaption) rateCaption.textContent = c.rate_type === 'per_hour' ? 'Minimum: \u20A615' : 'Minimum: \u20A6100';

        // Toggle verifications visibility
        const vEl = document.getElementById('demo-verifications-field');
        if (vEl) vEl.style.display = c.rate_type === 'fixed_daily' ? 'block' : 'none';

        updateBudgetDisplay();
      });
      return sel;
    });
    rateTypeField.style.display = 'none';
    rateTypeField.setAttribute('aria-hidden', 'true');

    // Verifications (Only for fixed_daily)
    const vField = el('div', { id: 'demo-verifications-field', className: 'demo-field', style: `display: ${c.rate_type === 'fixed_daily' ? 'block' : 'none'};` },
      el('label', { className: 'demo-label' }, 'Total Verifications (per tricycle)'),
      el('input', {
        className: 'demo-input',
        type: 'number',
        min: '1',
        value: String(c.verifications),
        onInput: e => { c.verifications = Math.max(1, parseInt(e.target.value) || 1); updateBudgetDisplay(); }
      }),
      el('div', { className: 'demo-caption' }, 'Minimum: 1 verification')
    );

    wrap.appendChild(el('div', { className: 'demo-row' },
      rateTypeField,
      field(c.rate_type === 'per_hour' ? 'Rate per Hour (\u20A6)' : 'Daily Rate (\u20A6)', () => {
        const inp = el('input', { className: 'demo-input', type: 'number', id: 'demo-rate-input', min: c.rate_type === 'per_hour' ? '15' : '100', value: String(c.rate_amount) });
        inp.addEventListener('input', e => { c.rate_amount = Math.max(0, parseFloat(e.target.value) || 0); updateBudgetDisplay(); });
        return inp;
      }, 'demo-rate-label', c.rate_type === 'per_hour' ? 'Minimum: \u20A615' : 'Minimum: \u20A6100', 'demo-rate-caption'),
      vField
    ));

    // Sticker Upload Simulation (Required to submit in portal)
    wrap.appendChild(el('div', { className: 'demo-field' },
      el('label', { className: 'demo-label' }, 'Campaign Sticker Design (Required to submit)'),
      el('div', {
        className: 'demo-upload-zone',
        id: 'demo-upload-zone',
        style: 'border: 2px dashed #d1d5db; border-radius: 12px; padding: 16px; text-align: center; cursor: pointer; transition: all 0.2s;',
        onClick: () => {
          const mockFile = document.createElement('input');
          mockFile.type = 'file';
          mockFile.accept = 'image/*';
          mockFile.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
              const reader = new FileReader();
              reader.onload = (re) => {
                state.campaign.sticker_preview = re.target.result;
                const zone = document.getElementById('demo-upload-zone');
                if (zone) {
                  zone.innerHTML = '';
                  zone.appendChild(
                    el('div', { style: 'display:flex;align-items:center;justify-content:center;gap:10px;' },
                      el('img', { src: re.target.result, style: 'max-height:56px;max-width:90px;object-fit:contain;border-radius:6px;border:1px solid #e5e7eb;background:#fff;padding:2px;' }),
                      el('span', { style: 'font-size:.82rem;color:#4b5563;font-weight:500;' }, 'Sticker design ready (click to replace)')
                    )
                  );
                  zone.style.borderColor = '#8b5cf6';
                  zone.style.background = '#f5f3ff';
                }
                const sizesBox = document.getElementById('demo-printing-sizes');
                if (sizesBox && state.campaign.include_printing) {
                  sizesBox.innerHTML = '';
                  sizesBox.appendChild(renderStickerPreviews(re.target.result));
                }
                updateBudgetDisplay();
              };
              reader.readAsDataURL(file);
            }
          };
          mockFile.click();
        }
      },
        state.campaign.sticker_preview
          ? el('div', { style: 'display:flex;align-items:center;justify-content:center;gap:10px;' },
              el('img', { src: state.campaign.sticker_preview, style: 'max-height:56px;max-width:90px;object-fit:contain;border-radius:6px;border:1px solid #e5e7eb;background:#fff;padding:2px;' }),
              el('span', { style: 'font-size:.82rem;color:#4b5563;font-weight:500;' }, 'Sticker design ready (click to replace)')
            )
          : 'Click to upload or drag sticker design (optional to preview estimate)'
      )
    ));

    // Optional Stika Sticker Printing (Defaults ON)
    wrap.appendChild(el('div', {
      className: 'demo-field',
      style: 'border:1px solid #e5e7eb;border-radius:12px;padding:12px 14px;background:#fff;'
    },
      el('label', {
        style: 'display:flex;align-items:center;gap:8px;cursor:pointer;font-size:.9rem;font-weight:600;color:#111827;'
      },
        (() => {
          const cb = el('input', {
            type: 'checkbox',
            id: 'demo-include-printing',
            onChange: (e) => {
              state.campaign.include_printing = e.target.checked;
              const sizesBox = document.getElementById('demo-printing-sizes');
              const selfNote = document.getElementById('demo-self-supplied-note');
              if (sizesBox) {
                sizesBox.style.display = state.campaign.include_printing ? 'block' : 'none';
                if (state.campaign.include_printing) {
                  sizesBox.innerHTML = '';
                  sizesBox.appendChild(renderStickerPreviews(state.campaign.sticker_preview));
                }
              }
              if (selfNote) {
                selfNote.style.display = state.campaign.include_printing ? 'none' : 'block';
              }
              updateBudgetDisplay();
            }
          });
          cb.checked = Boolean(state.campaign.include_printing);
          return cb;
        })(),
        'Have Stika print your campaign stickers'
      ),
      el('div', {
        id: 'demo-self-supplied-note',
        style: `margin-top:6px;font-size:.78rem;color:#6b7280;display:${state.campaign.include_printing ? 'none' : 'block'};`
      }, 'Self-supplied stickers selected (\u20A60 printing fee). You still attach sticker artwork for riders and verification.'),
      el('div', {
        id: 'demo-printing-sizes',
        style: `margin-top:10px;display:${state.campaign.include_printing ? 'block' : 'none'};`
      }, state.campaign.include_printing ? renderStickerPreviews(state.campaign.sticker_preview) : '')
    ));

    // Budget display
    const b = calcBudget();
    wrap.appendChild(el('div', { className: 'demo-budget-display', id: 'demo-budget-box' },
      el('div', { style: 'font-size:.85rem;color:#6b7280;margin-bottom:4px;font-weight:600;' }, 'Estimated Total Budget'),
      el('div', { className: 'demo-budget-amount', id: 'demo-budget-amount' }, fmtMoney(b.total)),
      el('div', { className: 'demo-budget-breakdown', id: 'demo-budget-breakdown' }, formatBudgetBreakdownText(b))
    ));

    return wrap;
  }

  function field(label, inputFn, labelId, captionText, captionId) {
    const d = el('div', { className: 'demo-field' });
    const lbl = el('label', { className: 'demo-label' }, label);
    if (labelId) lbl.id = labelId;
    d.appendChild(lbl);
    d.appendChild(inputFn());
    if (captionText) {
      d.appendChild(el('div', { className: 'demo-caption', id: captionId }, captionText));
    }
    return d;
  }

  function updateBudgetDisplay() {
    const amtEl = document.getElementById('demo-budget-amount');
    const brkEl = document.getElementById('demo-budget-breakdown');
    const b = calcBudget();

    if (amtEl) amtEl.textContent = fmtMoney(b.total);
    if (brkEl) brkEl.textContent = formatBudgetBreakdownText(b);
  }

  function buildEconomicsRows(c, b) {
    const stikaLabel = state.feeRates.loaded
      ? `Stika Service Fee (${b.stikaServiceFeeRate}%)`
      : 'Stika Service Fee';
    const agencyLabel = state.feeRates.loaded
      ? `Agency Fee (${b.agencyFeeRate}%)`
      : 'Agency Fee';
    const totalBudget = b.total;
    const vat = Math.round(totalBudget * 0.075);
    return [
      ecoRow('Base Cost', fmtMoney(b.adsCost)),
      ...(c.rate_type === 'fixed_daily' ? [ecoRow('Verifications', fmtMoney(b.verificationsCost))] : []),
      ...(b.stickersCost > 0
        ? [ecoRow(`Sticker Printing (${c.sticker_size})`, fmtMoney(b.stickersCost))]
        : [ecoRow('Sticker Printing (Self-supplied)', fmtMoney(0))]),
      ecoRow(stikaLabel, fmtMoney(b.stikaServiceFee)),
      ecoRow(agencyLabel, fmtMoney(b.agencyFee)),
      ecoRow('Estimated VAT (7.5%)', fmtMoney(vat)),
      el('div', { className: 'demo-eco-total' },
        el('span', null, 'Projected Total'),
        el('span', null, fmtMoney(totalBudget + vat))
      )
    ];
  }

  function refreshStep2Economics() {
    const c = state.campaign;
    const b = calcBudget();
    const budgetMetric = document.getElementById('demo-dash-total-budget');
    if (budgetMetric) budgetMetric.textContent = fmtMoney(b.total);
    const ecoBody = document.getElementById('demo-eco-body');
    if (ecoBody) {
      ecoBody.innerHTML = '';
      buildEconomicsRows(c, b).forEach(node => ecoBody.appendChild(node));
    }
  }

  function updateRadiusLabel() {
    const lbl = document.getElementById('demo-radius-label');
    if (lbl) lbl.textContent = (state.campaign.radius_meters / 1000).toFixed(1) + ' km';
  }

  // ── Step 2: Simulated Dashboard ────────────────────────────────────
  function renderStep2() {
    const c = state.campaign;
    const b = calcBudget();
    const totalBudget = b.total;

    // Simulate some real-time data for the premium feel
    const spentPct = 35 + Math.random() * 30; // 35-65%
    const exposureHours = Math.round(c.duration_days * c.tricycles * 10 * (spentPct / 100));
    const remainingDays = Math.max(1, Math.round(c.duration_days * ((100 - spentPct) / 100)));
    const riders = c.tricycles;

    const wrap = el('div', null);

    // Campaign header with a more premium look
    wrap.appendChild(el('div', { className: 'demo-dash-header' },
      el('div', null,
        el('h3', { className: 'demo-dash-title' }, c.name || 'Untitled Campaign'),
        el('div', { className: 'demo-dash-subtitle' },
          el('span', { className: 'demo-tag' }, CAMPAIGN_TYPES.find(t => t.value === c.type)?.label),
          el('span', null, el('i', { className: 'demo-icon-loc' }), c.location_name))
      ),
      el('div', { className: 'demo-status-container' },
        el('span', { className: 'demo-status-pulse' }),
        el('span', { className: 'demo-status-text' }, 'Live Now')
      )
    ));

    // Metric cards with icons and better styling
    wrap.appendChild(el('div', { className: 'demo-dash-grid' },
      dashCard('Total Budget', fmtMoney(totalBudget), '₦', 'demo-dash-total-budget'),
      dashCard('Remaining', remainingDays + ' days', '📅'),
      dashCard('Exposure', exposureHours.toLocaleString() + ' hrs', '⏱'),
      dashCard('Fleet Size', String(riders), '🛺')
    ));

    // Live Economics Section
    const ecoBox = el('div', { className: 'demo-eco-card' },
      el('div', { className: 'demo-eco-header' },
        el('span', null, 'Campaign Economics'),
        el('span', { className: 'demo-eco-badge' }, 'Real-time')
      ),
      el('div', { className: 'demo-eco-body', id: 'demo-eco-body' },
        ...buildEconomicsRows(c, b)
      )
    );
    wrap.appendChild(ecoBox);

    // Budget utilisation bar with premium styling
    wrap.appendChild(el('div', { className: 'demo-field' },
      el('div', { className: 'demo-progress-label' },
        el('span', null, 'Budget Utilization'),
        el('span', { className: 'demo-pct-text' }, Math.round(spentPct) + '%')
      ),
      el('div', { className: 'demo-progress-container' },
        el('div', { className: 'demo-progress-fill-premium', style: 'width:' + spentPct + '%;' })
      )
    ));

    // Mini map
    wrap.appendChild(el('div', { className: 'demo-field' },
      el('label', { className: 'demo-label' }, 'Geofence Coverage'),
      el('div', { id: 'demo-minimap-premium', className: 'demo-minimap-premium' })
    ));

    // Simulation Notice
    wrap.appendChild(el('div', { className: 'demo-notice-green' },
      '✨ This dashboard visualizes your campaign performance in real-time. Data is simulated based on your configuration.'
    ));

    return wrap;
  }

  function ecoRow(label, value) {
    return el('div', { className: 'demo-eco-row' },
      el('span', { className: 'label' }, label),
      el('span', { className: 'value' }, value)
    );
  }

  function dashCard(label, value, icon, valueId) {
    const valNode = el('div', { className: 'value' }, value);
    if (valueId) valNode.id = valueId;
    return el('div', { className: 'demo-dash-card-premium' },
      el('div', { className: 'icon' }, icon),
      el('div', { className: 'content' },
        el('div', { className: 'label' }, label),
        valNode
      )
    );
  }

  // ── Step 3: Client Signup Handoff ───────────────────────────────────
  function renderStep3() {
    const c = state.campaign;
    const b = calcBudget();
    const wrap = el('div', null);
    const typeLbl = CAMPAIGN_TYPES.find(t => t.value === c.type)?.label || c.type;
    const rateSummary = c.rate_type === 'per_hour'
      ? `${fmtMoney(c.rate_amount)}/hr`
      : `${fmtMoney(c.rate_amount)}/day`;
    const metaParts = [
      `${c.location_name} (${(c.radius_meters / 1000).toFixed(1)} km)`,
      `${c.duration_days} days`,
      `${c.tricycles} tricycles`,
      rateSummary,
      c.include_printing ? `Stika printing (${c.sticker_size})` : 'Self-supplied stickers',
    ];

    wrap.appendChild(el('div', { className: 'demo-handoff-card' },
      el('div', { className: 'demo-handoff-top' },
        el('div', null,
          el('h3', { className: 'demo-handoff-title' }, c.name || 'Untitled Campaign'),
          el('div', { className: 'demo-handoff-type' }, typeLbl)
        ),
        el('div', { className: 'demo-handoff-budget' },
          el('span', { className: 'demo-handoff-budget-label' }, 'Est. Budget'),
          el('strong', { id: 'demo-handoff-est-total' }, fmtMoney(b.total))
        )
      ),
      el('p', { className: 'demo-handoff-meta' }, metaParts.join(' \u2022 ')),
      el('p', { className: 'demo-handoff-note' },
        'Continue to create a free Stika Client account so you can submit this campaign directly. After submission, our team reviews your setup and prepares your campaign for rollout.'
      )
    ));

    if (c.sticker_preview) {
      wrap.appendChild(el('div', { className: 'demo-note-amber' },
        'Sticker artwork note: Browser security prevents moving uploaded image files across sites. You can quickly re-attach your sticker design in the Client Portal before final submission.'
      ));
    }

    wrap.appendChild(field('Campaign Brief / Message (optional)', () => {
      const ta = el('textarea', { className: 'demo-textarea', id: 'demo-message', placeholder: 'Tell us about your campaign goals, messaging, or rollout notes...' });
      if (!state.contact.messageManuallyEdited || !state.contact.message) {
        state.contact.message = buildPrefillMessage();
      }
      ta.value = state.contact.message;
      const syncMessage = e => {
        state.contact.message = e.target.value;
        state.contact.messageManuallyEdited = true;
        const link = document.getElementById('demo-login-link');
        if (link) link.href = getClientPortalAuthUrl('login');
      };
      ta.addEventListener('input', syncMessage);
      ta.addEventListener('change', syncMessage);
      return ta;
    }));

    const loginLink = el('a', {
      id: 'demo-login-link',
      href: getClientPortalAuthUrl('login'),
      className: 'demo-handoff-link',
      onClick: e => {
        e.preventDefault();
        window.location.href = getClientPortalAuthUrl('login');
      }
    }, 'Log in to Submit \u2192');

    wrap.appendChild(el('div', { className: 'demo-handoff-login-row' },
      el('span', null, 'Already have a Stika client account? '),
      loginLink
    ));

    // Error display
    if (state.error) {
      wrap.appendChild(el('div', { className: 'demo-error' }, state.error));
    }

    return wrap;
  }

  function buildPrefillMessage() {
    const c = state.campaign;
    const name = state.contact.full_name || 'Client';
    const typeLbl = CAMPAIGN_TYPES.find(t => t.value === c.type)?.label || c.type;
    const rateLbl = c.rate_type === 'per_hour' ? `\u20A6${c.rate_amount}/hour` : `\u20A6${c.rate_amount}/day`;
    const stickerPart = c.include_printing
      ? ` with ${c.sticker_size} Stika-printed stickers`
      : ' with self-supplied stickers';
    const verificationPart = c.rate_type === 'fixed_daily' ? ` and ${c.verifications} verifications per tricycle` : '';

    return `Hello, I am ${name} and I would like to submit a ${typeLbl} campaign in ${c.location_name} for ${c.duration_days} days with ${c.tricycles} tricycles${stickerPart}${verificationPart} at ${rateLbl}. Estimated budget is ${fmtMoney(calcBudget().total)}.`;
  }

  function buildDraftPayload() {
    const c = state.campaign;
    const message = (state.contact.message || buildPrefillMessage() || '').trim();
    return {
      v: 1,
      name: (c.name || '').trim() || 'My Stika Campaign',
      campaignType: c.type || 'brand_awareness',
      hasSticker: Boolean(c.sticker_preview),
      includePrinting: Boolean(c.include_printing),
      stickerSize: c.sticker_size || 'medium',
      stickerOmittedDueToSize: Boolean(c.sticker_preview),
      notes: message,
      notesManuallyEdited: Boolean(state.contact.messageManuallyEdited),
      geofence: {
        name: c.location_name || 'Campaign Area',
        locationLabel: c.location_name || 'Campaign Area',
        latitude: Number(c.lat),
        longitude: Number(c.lng),
        radiusKm: +(Number(c.radius_meters || 5000) / 1000).toFixed(1),
        durationDays: Math.max(7, Math.floor(Number(c.duration_days) || 30)),
        tricycles: clampTricycles(c.tricycles || 25),
        rateType: c.rate_type === 'per_hour' ? 'per_hour' : 'fixed_daily',
        dailyRate: c.rate_type === 'fixed_daily' ? Number(c.rate_amount || 500) : 500,
        hourlyRate: c.rate_type === 'per_hour' ? Number(c.rate_amount || 50) : 50,
        requiredVerifications: c.rate_type === 'fixed_daily'
          ? Math.max(1, Math.floor(Number(c.verifications) || 1))
          : 1,
      },
    };
  }

  function encodeDraftPayload(payload) {
    const json = JSON.stringify(payload);
    if (typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(json);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
      }
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    return btoa(unescape(encodeURIComponent(json)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  function getClientPortalAuthUrl(mode) {
    const base = getClientPortalBase();
    const resumeTarget = '/client/campaigns/create?resume=submit';
    const draft = encodeDraftPayload(buildDraftPayload());
    const params = new URLSearchParams();
    if (mode !== 'login') {
      params.set('userType', 'client');
    }
    params.set('redirect', resumeTarget);
    params.set('draft', draft);
    const route = mode === 'login' ? '/auth/login' : '/auth/signup';
    return `${base}${route}?${params.toString()}`;
  }

  // ── Main render ────────────────────────────────────────────────────
  function render() {
    const body = document.getElementById('demo-body');
    if (!body) return;
    body.innerHTML = '';

    // Update Header Title based on step
    const headerTitle = document.querySelector('.demo-header h2');
    if (headerTitle) {
      if (state.step === 1) headerTitle.textContent = 'Create Campaign';
      else if (state.step === 2) headerTitle.textContent = 'Campaign Dashboard';
      else if (state.step === 3) headerTitle.textContent = 'Submit Campaign';
    }

    // Progress
    body.appendChild(renderProgress());

    // Step content
    let content;
    if (state.step === 1) content = renderStep1();
    else if (state.step === 2) content = renderStep2();
    else content = renderStep3();

    const contentWrap = el('div', { className: 'demo-body' });
    contentWrap.appendChild(content);

    // Nav buttons
    const nav = el('div', { className: 'demo-nav' });
    if (state.step > 1) {
      nav.appendChild(el('button', { className: 'demo-btn demo-btn-secondary', onClick: () => goStep(state.step - 1) }, '\u2190 Back'));
    } else {
      nav.appendChild(el('div'));
    }
    if (state.step < 3) {
      nav.appendChild(el('button', { className: 'demo-btn demo-btn-primary', onClick: () => goStep(state.step + 1) }, 'Next \u2192'));
    } else {
      const submitBtn = el('button', {
        className: 'demo-btn demo-btn-primary',
        id: 'demo-submit-btn',
        onClick: submit
      }, 'Submit');
      nav.appendChild(submitBtn);
    }
    contentWrap.appendChild(nav);
    body.appendChild(contentWrap);

    // Post-render: init maps
    if (state.step === 1) {
      loadLeaflet().then(() => {
        initMap('demo-map');
      }).catch(() => {
        const mapEl = document.getElementById('demo-map');
        if (mapEl) mapEl.innerHTML = '<div class="demo-map-loading">Could not load map</div>';
      });
    }
    if (state.step === 2) {
      loadLeaflet().then(() => {
        initMiniMap('demo-minimap-premium');
      }).catch(() => { });
    }
  }

  function goStep(n) {
    // Validation before proceeding
    if (state.step === 1 && n === 2) {
      if (!state.campaign.name.trim()) {
        alert('Please enter a campaign name.');
        return;
      }

      const c = state.campaign;
      const tricyclesInp = document.getElementById('demo-tricycles-input');
      const rawTricycles = tricyclesInp ? parseInt(tricyclesInp.value, 10) : c.tricycles;
      if (!Number.isFinite(rawTricycles) || rawTricycles < minTricycles || rawTricycles > MAX_TRICYCLES) {
        alert(`Number of tricycles must be between ${minTricycles} and ${MAX_TRICYCLES.toLocaleString()}.`);
        return;
      }
      c.tricycles = clampTricycles(rawTricycles);

      const minRate = c.rate_type === 'per_hour' ? 15 : 100;
      if (c.rate_amount < minRate) {
        alert(`Minimum rate for ${c.rate_type === 'per_hour' ? 'hourly' : 'daily'} campaigns is \u20A6${minRate}.`);
        return;
      }
    }

    // Clean up existing maps when leaving a step
    if (state.step === 1 && map) {
      map.remove(); map = null; marker = null; circle = null;
    }
    if (state.step === 2 && miniMap) {
      miniMap.remove(); miniMap = null; miniCircle = null;
    }

    state.step = n;
    state.error = '';

    render();

    // Scroll panel to top
    const panel = document.querySelector('.demo-panel');
    if (panel) panel.scrollTop = 0;
  }

  // ── Client Portal Redirect ─────────────────────────────────────────
  function submit() {
    if (state.submitting) return;
    state.error = '';
    state.submitting = true;

    const btn = document.getElementById('demo-submit-btn');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="demo-spinner"></span>Submitting...';
    }

    window.location.href = getClientPortalAuthUrl('signup');
  }

  // ── Open / Close ───────────────────────────────────────────────────
  function open() {
    // Reset state
    state.step = 1;
    state.campaign.rate_type = 'fixed_daily';
    state.contact = { full_name: '', email: '', phone: '', message: '', messageManuallyEdited: false };
    state.error = '';
    state.submitting = false;
    map = null; marker = null; circle = null; miniMap = null; miniCircle = null;

    const overlay = document.getElementById('demo-overlay');
    if (overlay) {
      overlay.classList.add('active');
      document.body.style.overflow = 'hidden';
      render();
      loadFeeDefaults();
    }
  }

  function close() {
    // Clean up maps
    if (map) { try { map.remove(); } catch (e) { } map = null; marker = null; circle = null; }
    if (miniMap) { try { miniMap.remove(); } catch (e) { } miniMap = null; miniCircle = null; }

    const overlay = document.getElementById('demo-overlay');
    if (overlay) {
      overlay.classList.remove('active');
      document.body.style.overflow = '';
    }
  }

  // ── Public API ─────────────────────────────────────────────────────
  return { open, close };
})();
