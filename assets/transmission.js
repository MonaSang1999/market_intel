/* Cross-asset transmission map - interactive visualisation of six transmission chains.
   Data is bilingual and self-contained (no fetch), so it works from file:// and online. */
(function () {
  'use strict';

  // sign: '+' same direction, '-' opposite direction, '~' conditional / depends
  // role: 'start' | 'transmit' | 'modifier' | 'terminal'
  var CHAINS = [
    {
      id: 'fed-ust-usd-cn', no: '01',
      title: { en: 'Fed → Treasuries → USD → Chinese Assets', zh: '美联储 → 美债 → 美元 → 中国资产' },
      subtitle: { en: 'How a Fed repricing travels through rates and the dollar into Chinese assets',
                  zh: '美联储预期变化如何经由利率与美元传导至中国资产' },
      nodes: [
        { role: 'start', label: { en: 'Fed policy expectations', zh: '美联储政策预期' },
          detail: { en: 'Hawkish / dovish repricing of the policy path and terminal rate', zh: '对政策路径与终端利率的鹰派 / 鸽派重新定价' } },
        { role: 'transmit', label: { en: 'US short rates (2Y)', zh: '美国短端利率（2Y）' },
          detail: { en: 'Front end tracks the expected policy rate most directly', zh: '短端最直接地跟随预期政策利率' } },
        { role: 'transmit', label: { en: 'US long rates (10Y)', zh: '美国长端利率（10Y）' },
          detail: { en: 'Long end reflects growth, inflation and term premium', zh: '长端反映增长、通胀与期限溢价' } },
        { role: 'transmit', label: { en: 'DXY & China–US spread', zh: '美元指数与中美利差' },
          detail: { en: 'Rate differential and haven demand move the dollar', zh: '利差与避险需求推动美元' } },
        { role: 'transmit', label: { en: 'USD/CNH', zh: '美元 / 离岸人民币' },
          detail: { en: 'Dollar strength plus the rate gap pressure the offshore yuan', zh: '美元走强叠加利差对离岸人民币形成压力' } },
        { role: 'terminal', label: { en: 'China bonds / equities / flows', zh: '中国债券 / 股票 / 跨境资金' },
          detail: { en: 'Foreign flows, valuation and risk-appetite response', zh: '外资流向、估值与风险偏好的反应' } }
      ],
      edges: [
        { from: 0, to: 1, sign: '+', label: { en: 'Tighter expected policy lifts front-end yields', zh: '政策预期转紧抬升短端收益率' } },
        { from: 1, to: 2, sign: '~', label: { en: 'Usually same direction; may flatten or invert', zh: '通常同向；增长担忧下可能走平或倒挂' } },
        { from: 2, to: 3, sign: '+', label: { en: 'Widening US–China spread lifts the dollar', zh: '中美利差走阔推升美元' } },
        { from: 3, to: 4, sign: '+', label: { en: 'Stronger dollar pushes USD/CNH higher (CNY weaker)', zh: '美元走强推高 USD/CNH（人民币走弱）' } },
        { from: 4, to: 5, sign: '-', label: { en: 'CNY weakness and tight conditions pressure Chinese assets and drive outflows', zh: '人民币走弱与全球收紧压制中国资产并引发资金流出' } }
      ],
      conditions: [
        { en: 'Fed path is repriced by inflation / labour data rather than a growth scare', zh: '政策路径由通胀 / 就业数据而非增长恐慌驱动重新定价' },
        { en: 'China policy stays relatively loose, widening the policy-rate gap', zh: '中国政策相对宽松，政策利率差走阔' },
        { en: 'Capital channels (Bond Connect, Stock Connect) are open and liquid', zh: '债券通、陆股通等渠道开放且流动正常' }
      ],
      counter: [
        { en: 'Domestic stimulus lifts growth and offsets external tightening', zh: '国内刺激抬升增长，抵消外部收紧' },
        { en: 'Fed pivots dovish on recession fears, reversing the whole chain', zh: '美联储因衰退担忧转鸽，整条链反向' },
        { en: 'Managed FX or better risk appetite breaks the USD/CNH – equity link', zh: '汇率管理或风险偏好改善打断 USD/CNH 与股市的联系' },
        { en: 'Foreign flows stay anchored by long-term allocation, not the short-term rate gap', zh: '外资由长期配置而非短期利差决定，流出未兑现' }
      ]
    },
    {
      id: 'inf-real-gold', no: '02',
      title: { en: 'US Inflation → Real Yields → Gold', zh: '美国通胀 → 实际利率 → 黄金' },
      subtitle: { en: 'Is gold driven by real yields, the dollar, haven demand or physical supply?',
                  zh: '黄金行情究竟由实际利率、美元、避险需求还是实物供需驱动？' },
      nodes: [
        { role: 'start', label: { en: 'US CPI / Core PCE', zh: '美国 CPI / 核心 PCE' },
          detail: { en: 'Headline and core inflation and their surprise', zh: '整体与核心通胀数据及其超预期程度' } },
        { role: 'transmit', label: { en: '5Y / 10Y breakeven', zh: '5Y / 10Y 盈亏平衡通胀' },
          detail: { en: 'Market-implied inflation expectations', zh: '市场隐含的通胀预期' } },
        { role: 'transmit', label: { en: '5Y / 10Y real yield', zh: '5Y / 10Y 实际利率' },
          detail: { en: 'Nominal yield minus breakeven; the carry cost of holding gold', zh: '名义收益率减盈亏平衡；持有黄金的机会成本' } },
        { role: 'modifier', label: { en: 'US dollar (DXY)', zh: '美元指数（DXY）' },
          detail: { en: 'Gold is priced in dollars; parallel driver', zh: '黄金以美元计价；并行的驱动因素' } },
        { role: 'terminal', label: { en: 'Gold', zh: '黄金' },
          detail: { en: 'Spot price response', zh: '现货价格反应' } }
      ],
      edges: [
        { from: 0, to: 1, sign: '+', label: { en: 'Hot inflation lifts breakevens if expectations unanchor', zh: '通胀走高抬升盈亏平衡（若预期脱锚）' } },
        { from: 1, to: 2, sign: '-', label: { en: 'Higher breakevens compress real yields when nominals are sticky', zh: '名义利率黏性时，盈亏平衡上升压缩实际利率' } },
        { from: 2, to: 4, sign: '-', label: { en: 'Higher real yields raise gold carry cost → gold down', zh: '实际利率上升提高持金成本 → 金价下行' } },
        { from: 3, to: 4, sign: '-', label: { en: 'Stronger dollar makes gold dearer for non-USD buyers', zh: '美元走强使非美元买家购金更贵' } }
      ],
      diagnostic: [
        { en: 'Real-yield driven: gold falls as real yields rise, dollar stable, no haven bid', zh: '实际利率驱动：实际利率上行、美元平稳、无避险买盘时金价下跌' },
        { en: 'Dollar driven: gold moves inversely to DXY while real yields are flat', zh: '美元驱动：实际利率平稳时，金价与美元指数反向波动' },
        { en: 'Safe-haven driven: gold rallies with risk-off (VIX up, equities down) even if real yields rise', zh: '避险驱动：即便实际利率上行，避险情绪（VIX 升、股市跌）仍推升金价' },
        { en: 'Supply / demand driven: central-bank buying or physical demand keeps gold firm despite higher real yields', zh: '供需驱动：央行购金或实物需求使金价在实际利率上行时仍坚挺' }
      ],
      conditions: [
        { en: 'Inflation expectations respond to data rather than staying fully anchored', zh: '通胀预期会随数据变化，而非完全锚定' },
        { en: 'Nominal yields adjust slowly enough for real yields to actually move', zh: '名义利率调整足够缓慢，使实际利率真正变化' },
        { en: 'The dollar and haven channels can be separated from the real-yield channel', zh: '美元与避险渠道可与实际利率渠道区分开' }
      ],
      counter: [
        { en: 'Gold rises together with real yields and a strong dollar → the real-yield model is broken', zh: '金价与实际利率、强美元同时上涨 → 实际利率模型失效' },
        { en: 'Breakevens stay anchored despite hot CPI → the inflation channel is muted', zh: 'CPI 走高但盈亏平衡仍锚定 → 通胀渠道失效' },
        { en: 'Physical / central-bank demand dominates and overwhelms the macro drivers', zh: '实物 / 央行需求占主导，压过宏观驱动' }
      ]
    },
    {
      id: 'oil-inf-rates', no: '03',
      title: { en: 'Oil → Inflation → Rates → Risk Assets', zh: '原油 → 通胀 → 利率 → 风险资产' },
      subtitle: { en: 'From an oil shock to valuation, credit spreads and consumer cost',
                  zh: '从原油冲击到估值、信用利差与消费者成本' },
      nodes: [
        { role: 'start', label: { en: 'Brent / WTI', zh: '布伦特 / WTI 原油' },
          detail: { en: 'Supply-driven oil price shock', zh: '供给驱动的油价冲击' } },
        { role: 'transmit', label: { en: 'Energy inflation & breakevens', zh: '能源通胀与通胀预期' },
          detail: { en: 'Headline CPI and market inflation expectations', zh: '整体 CPI 与市场通胀预期' } },
        { role: 'transmit', label: { en: 'Yields & central-bank path', zh: '国债收益率与央行政策预期' },
          detail: { en: 'Policy expectations reprice toward tightening', zh: '政策预期转向收紧' } },
        { role: 'transmit', label: { en: 'Valuation / spreads / cost', zh: '股票估值 / 信用利差 / 消费者成本' },
          detail: { en: 'Discount rates, borrowing costs and household purchasing power', zh: '贴现率、融资成本与居民购买力' } },
        { role: 'terminal', label: { en: 'Risk assets', zh: '风险资产' },
          detail: { en: 'Equities and IG / HY credit', zh: '股票与投资级 / 高收益信用' } }
      ],
      edges: [
        { from: 0, to: 1, sign: '+', label: { en: 'Oil shock lifts headline inflation and expectations', zh: '油价冲击抬升整体通胀与通胀预期' } },
        { from: 1, to: 2, sign: '+', label: { en: 'Higher expected inflation pushes yields up and policy tighter', zh: '通胀预期上升推高收益率、政策趋紧' } },
        { from: 2, to: 3, sign: '+', label: { en: 'Higher discount rates compress valuation, widen spreads, raise costs', zh: '贴现率上升压缩估值、走阔利差、抬升成本' } },
        { from: 3, to: 4, sign: '-', label: { en: 'Tighter financial conditions weigh on risk assets', zh: '金融条件收紧压制风险资产' } }
      ],
      conditions: [
        { en: 'The oil move is supply-driven, so inflation and growth diverge', zh: '油价上涨由供给驱动，通胀与增长因此背离' },
        { en: 'The central bank reacts to headline inflation / expectations are not anchored', zh: '央行对整体通胀作出反应 / 通胀预期未锚定' },
        { en: 'Pass-through to core and wages is limited but expectations still move', zh: '向核心与工资的传导有限，但通胀预期仍变动' }
      ],
      counter: [
        { en: 'Demand-driven oil rally signals growth strength → equities may rise with oil', zh: '需求驱动的油价上涨意味着增长强劲 → 股市可能与油价同涨' },
        { en: 'The central bank looks through the supply shock, keeping real rates low', zh: '央行看穿供给冲击，维持低实际利率' },
        { en: 'Subsidies or price controls damp pass-through; margins absorb the shock', zh: '补贴或价格管制削弱传导；利润空间吸收冲击' }
      ]
    },
    {
      id: 'cn-growth-equity', no: '04',
      title: { en: 'China Growth → Industrials → Earnings → Equities', zh: '中国增长 → 工业品 → 企业盈利 → 股票' },
      subtitle: { en: 'From activity data to commodity prices, PPI, profits and cyclical stocks',
                  zh: '从活动数据到工业品价格、PPI、利润与周期股' },
      nodes: [
        { role: 'start', label: { en: 'PMI / output / FAI', zh: 'PMI / 工业增加值 / 固定资产投资' },
          detail: { en: 'Manufacturing and investment activity', zh: '制造业与投资活动' } },
        { role: 'transmit', label: { en: 'Copper / steel / coal', zh: '铜 / 钢铁 / 煤炭' },
          detail: { en: 'Industrial commodity prices and inventories', zh: '工业品价格与库存' } },
        { role: 'transmit', label: { en: 'PPI & corporate profits', zh: 'PPI 与企业利润' },
          detail: { en: 'Producer prices feeding into earnings', zh: '生产者价格向盈利传导' } },
        { role: 'transmit', label: { en: 'Cyclical earnings outlook', zh: '周期行业盈利预期' },
          detail: { en: 'Analyst revisions and forward estimates', zh: '盈利预测修正与远期预期' } },
        { role: 'terminal', label: { en: 'Cyclical equities', zh: '周期行业股票' },
          detail: { en: 'Materials, industrials and energy sectors', zh: '材料、工业与能源板块' } }
      ],
      edges: [
        { from: 0, to: 1, sign: '+', label: { en: 'Stronger activity lifts industrial demand and prices', zh: '活动走强抬升工业品需求与价格' } },
        { from: 1, to: 2, sign: '+', label: { en: 'Higher commodity prices lift PPI and upstream profits', zh: '工业品价格上涨抬升 PPI 与上游利润' } },
        { from: 2, to: 3, sign: '+', label: { en: 'Profit recovery raises cyclical earnings expectations', zh: '利润修复抬升周期行业盈利预期' } },
        { from: 3, to: 4, sign: '+', label: { en: 'Earnings upgrades support cyclical equity performance', zh: '盈利上修支撑周期股表现' } }
      ],
      conditions: [
        { en: 'The growth pickup is demand-led and broad, not just inventory restocking', zh: '增长回升由需求驱动且广泛，而非仅靠补库存' },
        { en: 'Commodity supply is relatively inelastic, so prices respond to demand', zh: '工业品供给相对缺乏弹性，价格对需求有反应' },
        { en: 'PPI gains pass through to corporate profits', zh: 'PPI 上涨能传导至企业利润' }
      ],
      counter: [
        { en: 'Inventory builds without end demand → the commodity rally fades', zh: '库存堆积而终端需求未跟上 → 工业品行情退潮' },
        { en: 'Upstream gains squeeze downstream margins; aggregate profits stay flat', zh: '上游涨价挤压下游利润；整体利润仍未改善' },
        { en: 'Policy support targets tech / consumption rather than old-economy cyclicals', zh: '政策支持指向科技 / 消费而非传统周期行业' }
      ]
    },
    {
      id: 'cn-property-fin', no: '05',
      title: { en: 'China Property → Credit → Consumption → Markets', zh: '中国房地产 → 信用 → 消费 → 金融市场' },
      subtitle: { en: 'How property stress propagates into credit, fiscal and financial markets',
                  zh: '房地产压力如何传导至信用、财政与金融市场' },
      nodes: [
        { role: 'start', label: { en: 'Property cycle', zh: '房地产周期' },
          detail: { en: 'Sales, prices, investment and inventory', zh: '销售、价格、投资与库存' } },
        { role: 'transmit', label: { en: 'Household long-term loans', zh: '居民中长期贷款' },
          detail: { en: 'Mortgage credit demand', zh: '按揭信贷需求' } },
        { role: 'transmit', label: { en: 'Land sales, fiscal & bank assets', zh: '土地成交、地方财政与银行资产' },
          detail: { en: 'Local-government fiscal and banking balance sheets', zh: '地方财政与银行资产负债表' } },
        { role: 'transmit', label: { en: 'Credit spreads & consumption', zh: '信用利差与消费' },
          detail: { en: 'Borrowing costs and household spending', zh: '融资成本与居民消费' } },
        { role: 'terminal', label: { en: 'Financial markets', zh: '金融市场' },
          detail: { en: 'Banks, property equities and credit bonds', zh: '银行股、地产股与信用债' } }
      ],
      edges: [
        { from: 0, to: 1, sign: '+', label: { en: 'A property downturn cuts mortgage credit demand', zh: '房地产下行削减按揭信贷需求' } },
        { from: 1, to: 2, sign: '+', label: { en: 'Weaker land sales and mortgages stress fiscal and bank assets', zh: '土地成交与按揭走弱加大财政与银行资产压力' } },
        { from: 2, to: 3, sign: '+', label: { en: 'Balance-sheet stress widens spreads and drags consumption', zh: '资产负债表压力走阔利差、拖累消费' } },
        { from: 3, to: 4, sign: '~', label: { en: 'Risk assets fall; high-grade bonds may rally on flight to quality', zh: '风险资产下跌；高等级债或因避险上涨' } }
      ],
      conditions: [
        { en: 'Property remains central to household balance sheets and local fiscal', zh: '房地产仍是居民资产负债表与地方财政的核心' },
        { en: 'Households are sensitive to leverage and home equity', zh: '居民对杠杆与房产净值敏感' },
        { en: 'Credit channels transmit the shock rather than being cushioned', zh: '信用渠道传导冲击，而非被缓冲' }
      ],
      counter: [
        { en: 'Policy backstop (easing, guaranteed delivery, whitelists) breaks the chain', zh: '政策托底（放松限购、保交楼、白名单）打断链条' },
        { en: 'Household balance sheets repair and services consumption decouples from property', zh: '居民资产负债表修复，服务消费与地产脱钩' },
        { en: 'Strong bank provisions absorb asset-quality deterioration', zh: '银行充足拨备吸收资产质量恶化' }
      ]
    },
    {
      id: 'spread-rmb-flows', no: '06',
      title: { en: 'China–US Spread → RMB → Cross-Border Flows', zh: '中美利差 → 人民币汇率 → 跨境资金' },
      subtitle: { en: 'From the rate differential to the currency and cross-border portfolio flows',
                  zh: '从利率差异到汇率与跨境组合资金流' },
      nodes: [
        { role: 'start', label: { en: 'China–US rate spread', zh: '中美利差（短端与长端）' },
          detail: { en: 'Short-end and long-end yield gaps', zh: '短端与长端收益率之差' } },
        { role: 'transmit', label: { en: 'DXY', zh: '美元指数（DXY）' },
          detail: { en: 'Global dollar strength', zh: '全球美元强弱' } },
        { role: 'transmit', label: { en: 'USD/CNY & USD/CNH', zh: 'USD/CNY 与 USD/CNH' },
          detail: { en: 'Onshore and offshore yuan', zh: '在岸与离岸人民币' } },
        { role: 'transmit', label: { en: 'Reserves, settlement & BoP', zh: '外汇储备、结售汇与跨境收支' },
          detail: { en: 'FX reserves, settlement surplus and balance of payments', zh: '外汇储备、结售汇与国际收支' } },
        { role: 'terminal', label: { en: 'Cross-border equity & bond flows', zh: '股票与债券跨境资金流' },
          detail: { en: 'Stock Connect and Bond Connect flows', zh: '陆股通与债券通资金流' } }
      ],
      edges: [
        { from: 0, to: 1, sign: '+', label: { en: 'A narrowing / inverted spread strengthens the dollar', zh: '利差收窄 / 倒挂推升美元' } },
        { from: 1, to: 2, sign: '+', label: { en: 'A stronger dollar lifts USD/CNY and USD/CNH', zh: '美元走强推高 USD/CNY 与 USD/CNH' } },
        { from: 2, to: 3, sign: '+', label: { en: 'Depreciation pressure drains reserves and the settlement surplus', zh: '贬值压力消耗外储与结售汇顺差' } },
        { from: 3, to: 4, sign: '+', label: { en: 'FX pressure and expected depreciation drive equity / bond outflows', zh: '汇率压力与贬值预期引发股债资金流出' } }
      ],
      conditions: [
        { en: 'Capital channels are open and investors are rate-sensitive', zh: '资本渠道开放，投资者对利率敏感' },
        { en: 'The yuan moves with managed flexibility; no strong policy counter-move', zh: '人民币有管理地浮动，无强力政策反向干预' },
        { en: 'US rates and the dollar move together', zh: '美债利率与美元同向变动' }
      ],
      counter: [
        { en: 'Strong reserves and a trade surplus buffer depreciation; settlement stays healthy', zh: '充足外储与贸易顺差缓冲贬值，结售汇保持健康' },
        { en: 'Policy (counter-cyclical factor, macro-prudential tools) interrupts the link', zh: '政策（逆周期因子、宏观审慎工具）打断传导' },
        { en: 'Long-term allocation and valuation, not the rate gap, drive portfolio flows', zh: '组合资金由长期配置与估值而非利差决定' }
      ]
    }
  ];

  function $(id) { return document.getElementById(id); }
  function bi(pair) {
    return '<span class="lang-en">' + (pair && pair.en != null ? pair.en : '') + '</span>' +
           '<span class="lang-zh">' + (pair && pair.zh != null ? pair.zh : '') + '</span>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var SIGN = {
    '+': { cls: 'tm-same', glyph: '+' },
    '-': { cls: 'tm-opp', glyph: '\u2212' },
    '~': { cls: 'tm-cond', glyph: '±' }
  };

  function nodeHtml(n) {
    return '<div class="tm-node tm-role-' + n.role + '">' +
      '<div class="tm-node-role">' + bi({ en: roleEn(n.role), zh: roleZh(n.role) }) + '</div>' +
      '<div class="tm-node-label">' + bi(n.label) + '</div>' +
      '<div class="tm-node-detail">' + bi(n.detail) + '</div>' +
      '</div>';
  }
  function roleEn(r) { return { start: 'Starting variable', transmit: 'Transmission', modifier: 'Parallel driver', terminal: 'Terminal asset' }[r] || ''; }
  function roleZh(r) { return { start: '起点变量', transmit: '中间传导', modifier: '并行因素', terminal: '终点资产' }[r] || ''; }

  function listHtml(items, cls) {
    return '<ul class="tm-list ' + cls + '">' + items.map(function (it) {
      return '<li>' + bi(it) + '</li>';
    }).join('') + '</ul>';
  }

  function chainHtml(c) {
    var nodes = c.nodes.map(nodeHtml).join('');
    var diag = c.diagnostic ?
      '<div class="tm-panel tm-diag"><div class="tm-panel-title">' +
        bi({ en: 'Attribution check · where does the move come from?', zh: '归因判断 · 行情究竟来自哪里？' }) +
      '</div>' + listHtml(c.diagnostic, 'tm-list-diag') + '</div>' : '';
    return '<article class="tm-chain" data-chain="' + c.id + '">' +
      '<button class="tm-chain-head" type="button" aria-expanded="true">' +
        '<span class="tm-no">' + c.no + '</span>' +
        '<span class="tm-head-text"><span class="tm-title">' + bi(c.title) + '</span>' +
        '<span class="tm-sub">' + bi(c.subtitle) + '</span></span>' +
        '<span class="tm-chev">▾</span>' +
      '</button>' +
      '<div class="tm-chain-body">' +
        '<div class="tm-scroll-hint">' + bi({ en: 'Scroll sideways to follow the chain →', zh: '横向滚动查看完整传导链 →' }) + '</div>' +
        '<div class="tm-flow" data-edges=\'' + JSON.stringify(c.edges) + '\'>' +
          '<svg class="tm-svg" aria-hidden="true"></svg>' +
          nodes +
          '<div class="tm-labels"></div>' +
        '</div>' +
        (diag ? '<div class="tm-panels-single">' + diag + '</div>' : '') +
        '<div class="tm-panels">' +
          '<div class="tm-panel tm-cond"><div class="tm-panel-title">' +
            bi({ en: 'Conditions for this to hold', zh: '影响成立的条件' }) +
          '</div>' + listHtml(c.conditions, 'tm-list-cond') + '</div>' +
          '<div class="tm-panel tm-counter"><div class="tm-panel-title">' +
            bi({ en: 'Counter-evidence that would overturn it', zh: '可能推翻该判断的反向证据' }) +
          '</div>' + listHtml(c.counter, 'tm-list-counter') + '</div>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function drawEdges(flow) {
    var svg = flow.querySelector('.tm-svg');
    var labels = flow.querySelector('.tm-labels');
    var nodes = [].slice.call(flow.querySelectorAll('.tm-node'));
    if (!svg || !labels || !nodes.length) return;
    var edges;
    try { edges = JSON.parse(flow.getAttribute('data-edges') || '[]'); } catch (e) { edges = []; }
    var W = flow.scrollWidth, H = flow.scrollHeight;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    labels.innerHTML = '';
    var parts = ['<defs>'];
    ['tm-same', 'tm-opp', 'tm-cond'].forEach(function (cls) {
      parts.push('<marker id="tm-arrow-' + cls + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
        '<path d="M0,0 L10,5 L0,10 z" class="tm-arrow-' + cls + '"></path></marker>');
    });
    parts.push('</defs>');
    edges.forEach(function (e) {
      var a = nodes[e.from], b = nodes[e.to];
      if (!a || !b) return;
      var s = SIGN[e.sign] || SIGN['~'];
      var ax = a.offsetLeft + a.offsetWidth, ay = a.offsetTop + a.offsetHeight / 2;
      var bx = b.offsetLeft, by = b.offsetTop + b.offsetHeight / 2;
      if (bx < ax) { ax = a.offsetLeft + a.offsetWidth / 2; ay = a.offsetTop + a.offsetHeight; bx = b.offsetLeft + b.offsetWidth / 2; by = b.offsetTop; }
      var mx = (ax + bx) / 2, my = (ay + by) / 2;
      // Long edges that skip intermediate nodes route below the row so they do not cross a node.
      var long = (e.to - e.from) > 1;
      var bow = long ? -46 : 18;
      var path = 'M' + ax + ',' + ay + ' Q' + mx + ',' + (my - bow) + ' ' + bx + ',' + by;
      parts.push('<path d="' + path + '" class="tm-line tm-line-' + s.cls + (long ? ' tm-line-long' : '') + '" marker-end="url(#tm-arrow-' + s.cls + ')"></path>');
      var chip = document.createElement('div');
      chip.className = 'tm-edge-chip ' + s.cls;
      chip.style.left = mx + 'px';
      chip.style.top = (my - bow / 2) + 'px';
      chip.innerHTML = '<b class="tm-sign">' + s.glyph + '</b><span class="tm-edge-label">' + bi(e.label) + '</span>';
      labels.appendChild(chip);
    });
    svg.innerHTML = parts.join('');
  }

  function drawAll() {
    document.querySelectorAll('.tm-flow').forEach(drawEdges);
  }

  function render() {
    var root = $('transmissionRoot');
    if (!root || root.getAttribute('data-rendered')) return;
    root.setAttribute('data-rendered', '1');
    root.innerHTML =
      '<div class="tm-toolbar">' +
        '<div class="tm-legend">' +
          '<span class="tm-legend-item"><b class="tm-swatch tm-same">+</b>' + bi({ en: 'Same direction', zh: '同向影响' }) + '</span>' +
          '<span class="tm-legend-item"><b class="tm-swatch tm-opp">−</b>' + bi({ en: 'Opposite direction', zh: '反向影响' }) + '</span>' +
          '<span class="tm-legend-item"><b class="tm-swatch tm-cond">±</b>' + bi({ en: 'Conditional', zh: '视条件而定' }) + '</span>' +
        '</div>' +
        '<button class="tm-toggle-all" type="button">' + bi({ en: 'Collapse all', zh: '全部收起' }) + '</button>' +
      '</div>' +
      '<div class="tm-chains">' + CHAINS.map(chainHtml).join('') + '</div>';
    root.querySelectorAll('.tm-chain-head').forEach(function (head) {
      head.addEventListener('click', function () {
        var chain = head.parentNode;
        var open = chain.classList.toggle('collapsed');
        head.setAttribute('aria-expanded', open ? 'false' : 'true');
      });
    });
    var all = root.querySelector('.tm-toggle-all');
    all.addEventListener('click', function () {
      var collapsed = root.querySelectorAll('.tm-chain.collapsed').length;
      var collapse = collapsed === 0;
      root.querySelectorAll('.tm-chain').forEach(function (c) { c.classList.toggle('collapsed', collapse); });
      root.querySelectorAll('.tm-chain-head').forEach(function (h) { h.setAttribute('aria-expanded', collapse ? 'false' : 'true'); });
      all.innerHTML = bi({ en: collapse ? 'Expand all' : 'Collapse all', zh: collapse ? '全部展开' : '全部收起' });
    });
    drawAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
  window.addEventListener('resize', function () {
    clearTimeout(window.__tmResize);
    window.__tmResize = setTimeout(drawAll, 120);
  });
})();
