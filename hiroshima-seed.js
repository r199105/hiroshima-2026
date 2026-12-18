/**
 * 2026 廣島冬旅完整範本與通用預設資料 (hiroshima-seed.js)
 * 可在「我的旅程庫」一鍵匯入到你的 Supabase 資料庫，或作為首次開啟的預設旅程。
 */

window.TRAVEL_DEFAULTS = {
  catIcons: {
    "餐飲": "🍜",
    "交通": "🚆",
    "購物": "🛍️",
    "門票": "🎟️",
    "住宿": "🏨",
    "其他": "📦"
  },
  mealIcons: {
    "早餐": "🥐",
    "午餐": "🍜",
    "下午茶": "☕",
    "晚餐": "🍻",
    "宵夜": "🍢",
    "不限": "📍"
  },
  placeCatIcons: {
    "景點": "📍",
    "餐飲": "🍽️",
    "咖啡甜點": "☕",
    "購物": "🛍️",
    "住宿": "🏨",
    "交通": "🚆"
  },
  placeSubcats: {
    "景點": [
      { value: "文化古蹟", label: "🏛️ 文化古蹟" },
      { value: "自然風景", label: "🌿 自然風景" },
      { value: "打卡地標", label: "📸 打卡地標" },
      { value: "博物館／美術館", label: "🎨 博物館／美術館" },
      { value: "樂園／體驗", label: "🎢 樂園／體驗" },
      { value: "溫泉", label: "♨️ 溫泉" },
      { value: "夜景", label: "🌃 夜景" },
      { value: "不限", label: "📍 一般景點／不限" }
    ],
    "餐飲": [
      { value: "早餐", label: "🥐 早餐" },
      { value: "午餐", label: "🍜 午餐" },
      { value: "下午茶", label: "☕ 下午茶" },
      { value: "晚餐", label: "🍻 晚餐" },
      { value: "宵夜", label: "🍢 宵夜" },
      { value: "小吃／夜市", label: "🍡 小吃／夜市" },
      { value: "不限", label: "🍽️ 不限時段" }
    ],
    "咖啡甜點": [
      { value: "下午茶", label: "☕ 咖啡廳／下午茶" },
      { value: "甜點／伴手禮", label: "🍰 甜點／蛋糕" },
      { value: "冰品／飲料", label: "🍧 冰品／飲料" },
      { value: "麵包烘焙", label: "🥖 麵包烘焙" },
      { value: "不限", label: "☕ 不限" }
    ],
    "購物": [
      { value: "衣服／服飾", label: "👕 衣服／服飾" },
      { value: "玩具／公仔", label: "🧸 玩具／公仔" },
      { value: "藥妝", label: "💊 藥妝" },
      { value: "電器／3C", label: "⚡ 電器／3C" },
      { value: "百貨／Outlet", label: "🛍️ 百貨／Outlet" },
      { value: "伴手禮", label: "🎁 伴手禮" },
      { value: "超市／雜貨", label: "🛒 超市／雜貨" },
      { value: "運動／戶外", label: "👟 運動／戶外" },
      { value: "書店／文具", label: "📚 書店／文具" },
      { value: "不限", label: "🛍️ 一般購物／不限" }
    ],
    "住宿": [
      { value: "飯店", label: "🏨 飯店" },
      { value: "溫泉旅館", label: "♨️ 溫泉旅館" },
      { value: "民宿／青旅", label: "🏡 民宿／青旅" },
      { value: "寄放行李", label: "🧳 寄放行李" },
      { value: "不限", label: "🏨 不限" }
    ],
    "交通": [
      { value: "車站／轉乘", label: "🚉 車站／轉乘" },
      { value: "巴士站", label: "🚌 巴士站" },
      { value: "碼頭／渡輪", label: "⛴️ 碼頭／渡輪" },
      { value: "機場", label: "✈️ 機場" },
      { value: "不限", label: "🚆 不限" }
    ]
  },
  bookingKindLabels: {
    "shinkansen": "🚄 新幹線",
    "local": "🚃 在來線／渡輪",
    "flight": "✈️ 航班",
    "hotel": "🏨 住宿",
    "ticket": "🎟️ 門票／活動"
  },
  genericChecklists() {
    return [
      {
        id: "cl_pre", icon: "🎟️", title: "行前預訂與準備",
        items: [
          { id: "p1", text: "確認機票與住宿訂單", done: false },
          { id: "p2", text: "準備當地網路（eSIM / SIM 卡）", done: false },
          { id: "p3", text: "預約熱門景點門票與餐廳", done: false },
          { id: "p4", text: "確認交通票券／信用卡海外回饋", done: false }
        ]
      },
      {
        id: "cl_pack", icon: "🧳", title: "打包清單",
        items: [
          { id: "k1", text: "護照（效期 6 個月以上）", done: false },
          { id: "k2", text: "實體信用卡與外幣現金", done: false },
          { id: "k3", text: "行動電源、充電線與轉接頭", done: false },
          { id: "k4", text: "常備藥品與換洗衣物", done: false }
        ]
      }
    ];
  },
  genericJpCards() {
    return [
      {
        id: "jp_hotel",
        cat: "🏨 住宿・計程車",
        title: "請載我到這間飯店（點 ✏️ 填入飯店日文名稱與地址）",
        jp: "すみません、こちらのホテルまでお願いします。",
        sub: "請按「✏️」貼上飯店日文名稱與地址，或點下方開啟 Google Maps 給司機看。",
        hasHotelMap: true
      },
      {
        id: "jp_rest",
        cat: "🍽️ 餐廳候位",
        title: "餐廳內用（兩位／有訂位）",
        jp: "すみません、2名です。空いていますか？\n（予約しています。名前は＿＿です）",
        sub: "不好意思，我們 2 位，請問有位子嗎？（有訂位時出示括號內句子）"
      },
      {
        id: "jp_taxfree",
        cat: "🛍️ 購物退稅",
        title: "免稅結帳（Tax-Free）",
        jp: "免税（めんぜい）手続きをお願いできますか？",
        sub: "請問可以辦理免稅手續嗎？（記得準備護照正本）"
      },
      {
        id: "jp_pay",
        cat: "💳 結帳付款",
        title: "結帳＆詢問刷卡／IC 卡",
        jp: "お会計をお願いします。\nクレジットカードかICカードは使えますか？",
        sub: "麻煩結帳。請問可以使用信用卡或交通 IC 卡嗎？"
      }
    ];
  }
};

window.buildHiroshimaSeed = function buildHiroshimaSeed(makeUuid, ownerId) {
  const tripId = makeUuid();
  const trip = {
    id: tripId,
    owner_id: ownerId || "local",
    shared_emails: [],
    share_pin: "",
    title: "2026 廣島冬旅",
    subtitle: "12/19–12/26 ・ 8 天 7 夜",
    country: "日本",
    icon: "⛩️",
    cover_url: "https://www.japan-guide.com/g23/3450_01.jpg",
    start_date: "2026-12-19",
    end_date: "2026-12-26",
    currency: "JPY",
    exchange_rate: 0.215,
    budget_twd: 60000,
    hotel_name: "廣島市區飯店（連住 7 晚）",
    hotel_url: "https://maps.app.goo.gl/rV92MtWXmrtdjSRH8",
    hotel_lat: 34.3977,
    hotel_lng: 132.4753,
    travelers: ["我", "旅伴"],
    tags: ["日本", "廣島", "JR Pass", "冬旅"],
    status: "planned",
    checklists: [
      {
        id: "cl_pre", icon: "🎟️", title: "行前預訂與準備",
        items: [
          { id: "p1", text: "購買 JR 西日本「岡山＆廣島＆山口地區鐵路周遊券 (5日)」", done: false },
          { id: "p2", text: "預約 6 段重點新幹線指定席（官網直購可提前 1 個月預約）", done: false },
          { id: "p3", text: "預購 12/19 廣島和平紀念資料館 WEB 門票（避開排隊／16:30預約制）", done: false },
          { id: "p4", text: "預約 12/22 倉敷川遊船船票＆ 12/24 廣島平安夜晚餐餐廳", done: false },
          { id: "p5", text: "準備日本上網（eSIM / SIM 卡）＆ Visit Japan Web 填寫", done: false },
          { id: "p6", text: "確認手機 Suica / ICOCA 餘額（搭廣電、巴士、宮島渡輪用）", done: false }
        ]
      },
      {
        id: "cl_pack", icon: "🧳", title: "冬季打包清單",
        items: [
          { id: "k1", text: "護照（確認效期 6 個月以上）", done: false },
          { id: "k2", text: "JR 官網刷卡用的「同一張實體信用卡」（現場領票必備！）", done: false },
          { id: "k3", text: "日幣現金（お好み村老店、神社、公車、小吃攤備用）", done: false },
          { id: "k4", text: "行動電源、充電線（冬天耗電快＋常查導航時刻）", done: false },
          { id: "k5", text: "保暖防風外套、發熱衣、圍巾手套（海邊與山頂風大）", done: false },
          { id: "k6", text: "好走防滑的步鞋（尾道下坡石階、宮島、秋芳洞微濕地面）", done: false },
          { id: "k7", text: "折疊傘、保濕護唇膏／護手霜（日本冬季室內暖氣很乾）", done: false }
        ]
      }
    ],
    jp_cards: [
      {
        id: "jp_hotel", cat: "🏨 住宿・計程車",
        title: "請載我到這間飯店（點 ✏️ 填入飯店名稱與地址）",
        jp: "すみません、こちらのホテルまでお願いします。",
        sub: "請按「✏️」貼上你的飯店日文名稱與地址，或點下方開啟 Google Maps 給司機看。",
        hasHotelMap: true
      },
      {
        id: "jp_jrpass", cat: "🚅 JR 領票",
        title: "領取 JR Pass ＆ 官網預約的指定席",
        jp: "JR西日本ネット予約のレールパスと指定席券を受け取りたいです。",
        sub: "我想領取 JR 西日本網路預約的鐵路周遊券與指定席車票（出示護照＋當初刷卡的原實體信用卡）。"
      },
      {
        id: "jp_akiyoshi", cat: "🚌 問巴士站",
        title: "新山口站 → 秋芳洞（防長巴士北口 2 號）",
        jp: "すみません、秋芳洞（しゅうほうどう）行きのバス乗り場はどこですか？",
        sub: "請問往秋芳洞的巴士乘車處在哪裡？（新山口站北口 2 號乘車處，週一 10:05 發車）"
      },
      {
        id: "jp_tomo", cat: "🚌 問巴士站",
        title: "福山站 → 鞆之浦（鞆鐵巴士南口 5 號）",
        jp: "すみません、鞆の浦（とものうら）行きのバス乗り場はどこですか？",
        sub: "請問往鞆之浦的巴士乘車處在哪裡？（福山站南口 5 號乘車處）"
      },
      {
        id: "jp_rest", cat: "🍽️ 餐廳候位",
        title: "餐廳內用（兩位／有訂位）",
        jp: "すみません、2名です。空いていますか？\n（予約しています。名前は＿＿です）",
        sub: "不好意思，我們 2 位，請問有位子嗎？（括號為：我有訂位，名字是＿＿）"
      },
      {
        id: "jp_taxfree", cat: "🛍️ 購物退稅",
        title: "免稅結帳（Tax-Free）",
        jp: "免税（めんぜい）手続きをお願いできますか？",
        sub: "請問可以辦理免稅手續嗎？（記得準備護照正本）"
      },
      {
        id: "jp_pay", cat: "💳 結帳付款",
        title: "結帳＆詢問刷卡／IC 卡",
        jp: "お会計をお願いします。\nクレジットカードかICカードは使えますか？",
        sub: "麻煩結帳。請問可以使用信用卡或交通 IC 卡（Suica / ICOCA）嗎？"
      }
    ]
  };

  const rawDays = [
    {
      day_date: "2026-12-19", day_index: 1, pass_tag: "不用Pass", is_pass: false, stay: "廣島",
      loc_name: "廣島市區", loc_lat: 34.3853, loc_lon: 132.4553,
      theme: "抵達廣島・和平公園＆聖誕市集",
      flight: {
        code: "CI112", label: "🛫 去程華航 CI112（07:10 TPE T2 → 10:25 HIJ）",
        fr24: "https://www.flightradar24.com/data/flights/ci112",
        fa: "https://www.flightaware.com/live/flight/CAL112",
        google: "https://www.google.com/search?q=CI112+flight+status"
      },
      photos: [
        { url: "https://www.japan-guide.com/g21/3400_03.jpg", caption: "原爆圓頂屋・廣島和平公園", emoji: "🕊️" },
        { url: "https://joyinhiroshima.com/uploads/2021/04/image6-10-1100x825.jpg", caption: "お好み村 廣島燒一條街", emoji: "🥞" }
      ],
      tip: "💡 廣島和平紀念資料館冬季 16:30-17:30 為完全預約制，建議提前買好 WEB 票；廣島站換 JR Pass 記得帶護照（官網購票須帶原實體信用卡）。",
      slots: {
        morningTransit: "CI112 07:10 TPE T2 → 10:25 HIJ；廣島機場 2 號乘車處搭利木津巴士往廣島站新幹線口（約 45-50 分，¥1,500，免預約）",
        morningPlan: "廣島站兌換 5 日 JR Pass 並預約新幹線指定席，前往飯店寄放行李",
        lunch: "廣島站周邊（ekie / minamoa）",
        afternoonTransit: "廣島站 2F 搭廣島電鐵路面電車至「原爆ドーム前」",
        afternoonPlan: "原子彈爆炸圓頂屋、廣島和平紀念公園與資料館；傍晚逛廣島城門公園（Hiroshima Gate Park）「廣島聖誕市集 2026」（12/19 免費入場）",
        dinner: "廣島本通商店街吃廣島燒（推薦：お好み村 2F-4F）",
        eveningTransit: "步行／廣島電鐵返回廣島站",
        eveningPlan: "欣賞和平大道免費「廣島夢幻燈光秀」（17:30-22:30）或逛飯店樓下 minamoa / ekie"
      },
      maps: ["廣島站", "原爆圓頂屋", "廣島和平紀念資料館", "ひろしまゲートパーク", "お好み村 廣島"],
      links: [
        { label: "🚌 廣島機場利木津巴士（繁中官網）", url: "https://www.hij.airport.jp/tw/" },
        { label: "🕊️ 和平紀念資料館（WEB購票）", url: "https://hpmmuseum.jp/" },
        { label: "🎄 廣島夢幻燈光秀官網", url: "https://www.dreamination.com/" }
      ]
    },
    {
      day_date: "2026-12-20", day_index: 2, pass_tag: "Pass D1", is_pass: true, stay: "廣島",
      loc_name: "尾道・鞆之浦", loc_lat: 34.4089, loc_lon: 133.2050,
      theme: "尾道山城 ＋ 福山鞆之浦夕陽",
      photos: [
        { url: "https://cdn.jeepe.jp/uploads/public_image/image/6371/normal_6e0d866a-7ab2-4041-b592-543333e25ffc.jpg", caption: "尾道・千光寺山城海景", emoji: "⛰️" },
        { url: "https://images.selfguidejapan.com/hero/se/SE003", caption: "鞆之浦・常夜燈夕陽", emoji: "🌅" }
      ],
      tip: "💡 12/7-25 尾道千光寺纜車運休，直接於尾道站搭計程車上山頂（約10分）一路下坡最省力；週日太田家住宅與多數尾道拉麵店皆有營業！",
      slots: {
        morningTransit: "廣島站搭山陽新幹線至福山（約 23-25 分）→ 轉 JR 山陽本線至尾道（約 20 分）；尾道站搭計程車上千光寺山頂（約 10 分）",
        morningPlan: "千光寺公園頂上展望台 PEAK → 步行下山經文學小路、千光寺、貓之細道、尾道本通商店街",
        lunch: "尾道拉麵（週日名店多有營業）",
        afternoonTransit: "約 13:00 由尾道搭 JR 山陽本線回福山站（約 20 分）→ 福山站南口 5 號乘車處搭鞆鐵巴士至鞆之浦／鞆港（約 30 分，¥580-620）",
        afternoonPlan: "鞆之浦港町散策：福禪寺對潮樓（09:00-17:00）、太田家住宅（10:00-17:00，週日開放）、常夜燈與海景咖啡欣賞瀨戶內海夕陽",
        dinner: "福山站或廣島站周邊餐廳（例：站前廣場 6F／ekie 廣島燒）",
        eveningTransit: "約 17:00 搭巴士回福山站 → 搭山陽新幹線返回廣島站（約 23 分）",
        eveningPlan: "返回飯店休息／逛廣島站 minamoa 或 ekie"
      },
      maps: ["尾道站", "千光寺頂上展望台 PEAK", "貓之細道 尾道", "福禪寺 對潮樓", "鞆之浦 常夜燈"],
      links: [
        { label: "🚌 鞆鐵巴士時刻表（福山↔鞆港）", url: "https://www.tomotetsu.co.jp/" },
        { label: "🏮 鞆之浦觀光資訊（對潮樓／太田家）", url: "https://tomonoura.life/" },
        { label: "⛰️ 尾道千光寺纜車官網（運休公告）", url: "https://mt-senkoji-rw.jp/" }
      ]
    },
    {
      day_date: "2026-12-21", day_index: 3, pass_tag: "Pass D2", is_pass: true, stay: "廣島",
      loc_name: "山口・秋芳洞", loc_lat: 34.1785, loc_lon: 131.4737,
      theme: "秋芳洞 ＋ 山口市深度一日遊",
      photos: [
        { url: "https://discover-chushi-japan.com/wp-content/uploads/2024/05/%E7%A7%8B%E8%8A%B3%E6%B4%9E%E5%A4%A7-1400x720.jpg", caption: "秋芳洞・日本最大鐘乳洞", emoji: "🪨" },
        { url: "https://www.visit-jy.com/media/cache/original/tourism_information/spot_images/35203aa0000003833_550448a81f22cafb100dbbb27646d448c49fa7cc.jpeg", caption: "國寶 瑠璃光寺五重塔", emoji: "🏯" }
      ],
      tip: "💡 週一 08:45 巴士不開！搭 09:05-09:20 新幹線剛好接 10:05 防長巴士（IC卡 ¥1,170），回程搭 14:24 中國 JR 巴士直達山口市（JR Pass 免費）。",
      slots: {
        morningTransit: "廣島站搭山陽新幹線（建議 09:05-09:20 發）至新山口站（約 31-35 分）→ 北口 2 號乘車處搭 10:05 防長巴士至秋芳洞（10:40 到，¥1,170）",
        morningPlan: "秋芳洞（全年無休，12 月 08:30-16:30 入洞，洞內恆溫 17°C）＆搭電梯上秋吉台展望台",
        lunch: "秋芳洞商店街用餐（14:15 前回到巴士站）",
        afternoonTransit: "14:24 秋芳洞搭中國 JR 巴士「秋吉線」直達縣廳前／湯田溫泉（約 15:09 湯田溫泉、15:18 縣廳前，Pass 免費）",
        afternoonPlan: "常榮寺雪舟庭（16:30 閉園）→ 瑠璃光寺五重塔（大修完工，賞日景＋日落點燈至 22:00）→ 傍晚至湯田溫泉泡免費足湯、找白狐雕像",
        dinner: "湯田溫泉周邊吃山口名物「瓦片蕎麥麵」",
        eveningTransit: "JR 山口線／巴士回新山口站 → 搭山陽新幹線返回廣島站（約 31-35 分）",
        eveningPlan: "返回飯店休息"
      },
      maps: ["新山口站", "秋芳洞", "常榮寺 雪舟庭", "瑠璃光寺 五重塔", "湯田溫泉 足湯"],
      links: [
        { label: "🚌 防長巴士時刻表（新山口↔秋芳洞）", url: "https://www.bochobus.co.jp/" },
        { label: "🚌 中國JR巴士（秋芳洞↔山口秋吉線）", url: "https://www.chugoku-jrbus.co.jp/" },
        { label: "🪨 秋芳洞・秋吉台官方觀光網", url: "https://karusuto.com/" }
      ]
    },
    {
      day_date: "2026-12-22", day_index: 4, pass_tag: "Pass D3", is_pass: true, stay: "廣島",
      loc_name: "倉敷", loc_lat: 34.5850, loc_lon: 133.7720,
      theme: "倉敷美觀地區 ＋ 三井 Outlet",
      photos: [
        { url: "https://www.japan-guide.com/g19/5751_01.jpg", caption: "倉敷美觀地區・白壁運河", emoji: "🛶" },
        { url: "https://place.matcha-jp.com/resize/1280x2000/2024/02/19-18-01-37-1001917491399653a9fe66550faa7442c7a7.webp?w=656", caption: "倉敷川夜間點燈氛圍", emoji: "✨" }
      ],
      tip: "💡 週二大原美術館（冬季 14:30 最後入館）與倉敷川遊船皆正常營業！避開平安夜人潮更悠閒，遊船當日券 09:00 開賣建議提前預約。",
      slots: {
        morningTransit: "廣島站搭山陽新幹線至岡山（約 35-40 分）→ 轉 JR 山陽本線至倉敷站（約 17 分）步行 10 分",
        morningPlan: "倉敷美觀地區（白壁運河、倉敷川遊船、牛仔布小店）、大原美術館（冬季 09:00-15:00，務必 14:30 前入館）",
        lunch: "倉敷美觀地區町家餐廳／咖啡館",
        afternoonTransit: "步行至倉敷站北口（約 10 分）",
        afternoonPlan: "倉敷美觀地區慢晃補逛 → 三井 OUTLET PARK 倉敷購物（10:00-20:00：BEAMS、UNITED ARROWS、NIKE、mont-bell、COACH 等，旁連通 Ario 倉敷）",
        dinner: "倉敷或廣島站周邊餐廳",
        eveningTransit: "倉敷搭 JR 轉新幹線返回廣島站",
        eveningPlan: "返回飯店休息／整理戰利品"
      },
      maps: ["倉敷美觀地區", "大原美術館", "倉敷館觀光案內所", "三井アウトレットパーク 倉敷"],
      links: [
        { label: "🛶 倉敷觀光網（倉敷川遊船預約）", url: "https://www.kurashiki-tabi.jp/" },
        { label: "🎨 大原美術館官方網站", url: "https://www.ohara.or.jp/" },
        { label: "🛍️ 三井 OUTLET PARK 倉敷", url: "https://mitsui-shopping-park.com/mop/kurashiki/" }
      ]
    },
    {
      day_date: "2026-12-23", day_index: 5, pass_tag: "Pass D4", is_pass: true, stay: "廣島",
      loc_name: "吳市", loc_lat: 34.2492, loc_lon: 132.5656,
      theme: "吳市軍港 ＋ AEON MALL 廣島府中",
      photos: [
        { url: "https://static.gltjp.com/glt/data/directory/13000/12506/20220109_114250_94b09204_w1920.webp", caption: "吳市・鐵鯨館退役潛艦", emoji: "🚢" },
        { url: "https://www.princehotels.com/hiroshima/wp-content/uploads/sites/19/2019/07/tetsu-no-kujira-kan-grand-prince-hotel-hiroshima.jpg", caption: "海上自衛隊吳史料館", emoji: "⚓" }
      ],
      tip: "💡 大和博物館已於 2026/4 重新開幕（可預買 Webket 線上票省排隊）；吳灣艦船巡遊白天班次免預約。AEON 必逛 3COINS 全國最大旗艦店、Workman、Standard Products！",
      slots: {
        morningTransit: "廣島站搭 JR 吳線快速「安芸路ライナー」至吳站（約 32 分，Pass 免費）",
        morningPlan: "大和博物館（2026/4 全新重新開幕，09:00-18:00）、海上自衛隊吳史料館（免費進退役潛艦，10:00-18:00）、吳灣艦船巡遊（約 35 分）",
        lunch: "吳市名物「海自咖哩」（視時間搭巴士順訪 Alley 烏小島公園看潛艦）",
        afternoonTransit: "約 15:00 搭 JR 吳線回廣島站 → 轉 JR 山陽本線 1 站至「天神川站」（約 3 分，Pass 免費）步行 5 分",
        afternoonPlan: "AEON MALL 廣島府中（中四國最大室內 Mall：3COINS +plus 旗艦店、#ワークマン女子、Standard Products、UA green label、URBAN RESEARCH DOORS、無印/UQ/GU、超大超市）",
        dinner: "AEON MALL 廣島府中美食街／餐廳",
        eveningTransit: "天神川站搭 JR 山陽本線 1 站返回廣島站（或搭接駁巴士）",
        eveningPlan: "超市採買／回飯店整理戰利品"
      },
      maps: ["大和博物館 吳市", "海上自衛隊吳史料館 鐵鯨館", "吳中央棧橋", "アレイからすこじま", "イオンモール広島府中"],
      links: [
        { label: "🚢 大和博物館官網（線上購票）", url: "https://yamato-museum.com/" },
        { label: "⚓ 鐵鯨館（海上自衛隊吳史料館）", url: "https://www.jmsdf-kure-museum.go.jp/" },
        { label: "🛍️ AEON MALL 廣島府中官網", url: "https://hiroshimafuchu-aeonmall.com/" }
      ]
    },
    {
      day_date: "2026-12-24", day_index: 6, pass_tag: "Pass D5", is_pass: true, stay: "廣島",
      loc_name: "岩國・廣島", loc_lat: 34.1670, loc_lon: 132.1780,
      theme: "岩國錦帶橋 ＋ 縮景園＆廣島平安夜",
      photos: [
        { url: "https://www.japan-guide.com/g17/6177_01.jpg", caption: "岩國・日本三大名橋 錦帶橋", emoji: "🌉" },
        { url: "https://www.japan-guide.com/g21/3403_02.jpg", caption: "廣島・縮景園庭園", emoji: "🌿" }
      ],
      tip: "🎄 12/24 平安夜！岩國城纜車週四正常開放，搭 14:20 前こだま返廣島從容逛廣島城二之丸(16:00)與縮景園(16:30)；今晚平安夜晚餐務必提早訂位，還可順逛聖誕市集與和平大道燈光秀！",
      slots: {
        morningTransit: "廣島站搭山陽新幹線こだま至新岩國（約 13-14 分）→ 轉岩國巴士至錦帶橋（約 15 分）",
        morningPlan: "錦帶橋（建議買入橋＋纜車＋天守套票）、吉香公園、搭纜車登岩國城天守（週四正常開放）",
        lunch: "岩國壽司、橋畔特色霜淇淋",
        afternoonTransit: "巴士回新岩國站 → 搭新幹線こだま返回廣島站（約 14 分，約 13:35-14:35 抵廣島）→ 步行 15 分或路面電車往縮景園／廣島城 → 傍晚往本通",
        afternoonPlan: "縮景園（09:00-17:00，最後入園 16:30）＆廣島城外觀與二之丸（最後入館 16:00）→ 傍晚悠閒逛本通商店街、袋町獨立咖啡館與選物店、廣島 PARCO（BEAMS/SHIPS 等）",
        dinner: "廣島市區平安夜餐廳（推薦提早訂位：かき船 かなわ／MABUI／酔心本店）",
        eveningTransit: "廣島電鐵或步行回廣島站",
        eveningPlan: "和平大道免費「廣島夢幻燈光秀」＆廣島城門公園聖誕市集（12/24 營業 11:00-21:00）感受平安夜氣氛"
      },
      maps: ["錦帶橋", "岩國城", "縮景園", "廣島城 二之丸", "廣島PARCO", "ひろしまゲートパーク"],
      links: [
        { label: "🚌 岩國巴士時刻表（新岩國↔錦帶橋）", url: "https://www.iwakuni-bus.com/" },
        { label: "🏯 岩國觀光＆纜車官網", url: "https://kankou.iwakuni-city.net/" },
        { label: "🌿 縮景園官方網站", url: "https://shukkeien.jp/" },
        { label: "🏯 廣島城官方網站", url: "https://hiroshimacastle.jp/" }
      ]
    },
    {
      day_date: "2026-12-25", day_index: 7, pass_tag: "不用Pass", is_pass: false, stay: "廣島",
      loc_name: "宮島", loc_lat: 34.2960, loc_lon: 132.3198,
      theme: "宮島超高大潮 ＋ 彌山夕陽一日遊",
      photos: [
        { url: "https://www.japan-guide.com/g23/3450_01.jpg", caption: "嚴島神社・大潮海上鳥居", emoji: "⛩️" },
        { url: "https://images.squarespace-cdn.com/content/v1/64203d9600825f68e2488772/c4324aec-cd86-4c8f-9676-213506f63c76/Miyajima-island-japan-bronwyn-townsend-cover-8.jpg", caption: "宮島夕陽・退潮大鳥居", emoji: "🌇" }
      ],
      tip: "🌊 今日潮汐：10:46 超高大潮（366cm）拍海上大鳥居 → 16:46 退潮夕陽大鳥居！搭 JR 與渡輪直接刷交通 IC 卡即可。",
      slots: {
        morningTransit: "廣島站搭 JR 山陽本線至宮島口（約 28 分，¥420）→ 步行 3 分轉 JR 西日本宮島渡輪（約 10 分，¥200＋訪問稅 ¥100）",
        morningPlan: "09:30 前登島，趁 10:46 超高大潮（366cm）參拜海上嚴島神社、拍海上大鳥居",
        lunch: "宮島表參道商店街（現烤廣島牡蠣、穴子飯、炸紅葉饅頭）",
        afternoonTransit: "免費接駁車或步行經紅葉谷公園搭宮島纜車（往返 ¥2,000）",
        afternoonPlan: "登獅子岩展望台、視體力健行登彌山頂；約 16:15 下山欣賞 16:46 退潮夕陽大鳥居",
        dinner: "廣島站 minamoa / ekie 餐廳",
        eveningTransit: "JR 宮島渡輪回宮島口 → JR 山陽本線返回廣島站",
        eveningPlan: "廣島站 minamoa / ekie 最後伴手禮採買與打包"
      },
      maps: ["宮島口棧橋", "嚴島神社", "宮島表參道商店街", "宮島纜車 紅葉谷站", "獅子岩展望台"],
      links: [
        { label: "🌊 宮島觀光協會（潮汐表）", url: "https://www.miyajima.or.jp/" },
        { label: "🚠 宮島纜車運轉狀態", url: "https://miyajima-ropeway.info/" },
        { label: "⛴️ JR 西日本宮島渡輪時刻表", url: "https://jr-miyajimaferry.co.jp/" }
      ]
    },
    {
      day_date: "2026-12-26", day_index: 8, pass_tag: "返台", is_pass: false, stay: "溫暖的家",
      loc_name: "廣島機場", loc_lat: 34.4361, loc_lon: 132.9194,
      theme: "搭機返台（CI113 HIJ → TPE）",
      flight: {
        code: "CI113", label: "🛬 回程華航 CI113（11:25 HIJ → 13:25 TPE T2）",
        fr24: "https://www.flightradar24.com/data/flights/ci113",
        fa: "https://www.flightaware.com/live/flight/CAL113",
        google: "https://www.google.com/search?q=CI113+flight+status"
      },
      photos: [
        { url: "https://joyinhiroshima.com/uploads/2021/10/IMG_9522_02.jpg", caption: "廣島市區美景回顧", emoji: "🏙️" },
        { url: "https://gethiroshima.com/wp-content/uploads/2025/10/okonomiyaki.webp", caption: "難忘的廣島美食記憶", emoji: "✈️" }
      ],
      tip: "⚠️ 12/26 為日本年末年始連假首個週六，往機場利木津巴士（新幹線口 5 號乘車處）建議 08:15 前排隊候車，預留客滿等下一班與國際線報到緩衝。",
      slots: {
        morningTransit: "08:15-08:30 退房，廣島站新幹線口 5 號乘車處搭利木津巴士往廣島機場（約 45-50 分，¥1,500）；CI113 11:25 HIJ → 13:25 TPE T2",
        morningPlan: "約 09:20 抵達廣島機場辦理登機、免稅店採買，搭機返台",
        lunch: "機上餐",
        afternoonTransit: "",
        afternoonPlan: "13:25 抵達桃園機場第二航廈，圓滿結束 8 天廣島冬旅！",
        dinner: "",
        eveningTransit: "",
        eveningPlan: ""
      },
      maps: ["廣島站新幹線口", "廣島機場"],
      links: [
        { label: "🚌 廣島站→機場利木津巴士（繁中官網）", url: "https://www.hij.airport.jp/tw/" },
        { label: "📡 CI113 即時航班（Flightradar24）", url: "https://www.flightradar24.com/data/flights/ci113" }
      ]
    }
  ];

  const days = rawDays.map(d => Object.assign({
    id: makeUuid(),
    trip_id: tripId,
    flight: null,
    done_slots: {},
    custom_stops: [],
    custom_links: [],
    note: ""
  }, d));

  const rawBookings = [
    { kind: "shinkansen", day_date: "2026-12-20", direction: "去程", route: "廣島 → 福山", carrier: "のぞみ / さくら / ひかり", time_window: "08:00–08:30", duration: "約23–25分", priority: "medium", priority_label: "建議預訂", note: "週日早上往尾道；優先選「さくら (2+2寬座)」，抵福山轉 JR 山陽本線至尾道。" },
    { kind: "shinkansen", day_date: "2026-12-20", direction: "回程", route: "福山 → 廣島", carrier: "のぞみ / さくら / ひかり", time_window: "17:40–18:50", duration: "約23–25分", priority: "high", priority_label: "★ 強烈建議預訂", note: "配合 16:48 或 17:43 鞆港巴士返福山；週日傍晚人潮多建議先劃位。" },
    { kind: "shinkansen", day_date: "2026-12-21", direction: "去程", route: "廣島 → 新山口", carrier: "のぞみ / さくら / ひかり", time_window: "09:05–09:20", duration: "約31–35分", priority: "high", priority_label: "★ 強烈建議預訂", note: "週一 08:45 巴士不開！搭此班剛好接新山口北口 2 號 10:05 防長巴士去秋芳洞。" },
    { kind: "shinkansen", day_date: "2026-12-21", direction: "回程", route: "新山口 → 廣島", carrier: "のぞみ / さくら / ひかり / こだま", time_window: "19:30–21:00", duration: "約31–35分", priority: "medium", priority_label: "建議預訂", note: "湯田溫泉晚餐後返廣島；優先選さくら (2+2寬座) 或のぞみ。" },
    { kind: "shinkansen", day_date: "2026-12-22", direction: "去程", route: "廣島 → 岡山", carrier: "のぞみ / みずほ / さくら", time_window: "08:00–09:00", duration: "約35–40分", priority: "high", priority_label: "★ 強烈建議預訂", note: "配合大原美術館冬季 14:30 最後入館＆倉敷川遊船；優先選みずほ/さくら。" },
    { kind: "shinkansen", day_date: "2026-12-22", direction: "回程", route: "岡山 → 廣島", carrier: "のぞみ / みずほ / さくら", time_window: "18:00–20:30", duration: "約35–40分", priority: "high", priority_label: "★ 強烈建議預訂", note: "週二避開平安夜尖峰更舒適！倉敷＋三井 Outlet 結束後返廣島。" },
    { kind: "shinkansen", day_date: "2026-12-24", direction: "去程", route: "廣島 → 新岩國", carrier: "こだま（僅こだま停靠）", time_window: "08:00–09:00", duration: "約13–14分", priority: "flex", priority_label: "可搭自由席", note: "車程僅 14 分可省劃位額度；班次約 1 小時 1 班。" },
    { kind: "shinkansen", day_date: "2026-12-24", direction: "回程", route: "新岩國 → 廣島", carrier: "こだま（僅こだま停靠）", time_window: "13:20–14:30", duration: "約13–14分", priority: "flex", priority_label: "可搭自由席", note: "搭 14:20 前班次即可從容接縮景園、廣島城二之丸與廣島平安夜。" },
    { kind: "local", day_date: "2026-12-20", direction: "去程", route: "福山 → 尾道", carrier: "JR 山陽本線", time_window: "待填（例 09:48–10:07）", duration: "約20分", priority: "flex", priority_label: "自由席", note: "Pass 涵蓋，全自由席免預訂。" },
    { kind: "local", day_date: "2026-12-20", direction: "回程", route: "尾道 → 福山", carrier: "JR 山陽本線", time_window: "待填（例 13:00–13:20）", duration: "約20分", priority: "flex", priority_label: "自由席", note: "抵福山後轉南口 5 號鞆鐵巴士往鞆之浦。" },
    { kind: "local", day_date: "2026-12-21", direction: "回程", route: "湯田溫泉／山口 → 新山口", carrier: "JR 山口線", time_window: "待填（晚餐後）", duration: "約20分", priority: "flex", priority_label: "自由席", note: "Pass 免費（秋芳洞 14:24 中國JR巴士直達山口市）。" },
    { kind: "local", day_date: "2026-12-22", direction: "去程", route: "岡山 → 倉敷", carrier: "JR 山陽本線", time_window: "待填（轉乘）", duration: "約17分", priority: "flex", priority_label: "自由席", note: "Pass 涵蓋，出站步行 10 分至美觀地區。" },
    { kind: "local", day_date: "2026-12-22", direction: "回程", route: "倉敷 → 岡山", carrier: "JR 山陽本線", time_window: "待填（傍晚）", duration: "約17分", priority: "flex", priority_label: "自由席", note: "Pass 涵蓋，抵岡山轉新幹線回廣島。" },
    { kind: "local", day_date: "2026-12-23", direction: "去程", route: "廣島 → 吳", carrier: "JR 吳線快速 安芸路ライナー", time_window: "待填（早上）", duration: "約32分", priority: "flex", priority_label: "自由席", note: "全自由席，Pass 免費。" },
    { kind: "local", day_date: "2026-12-23", direction: "回程", route: "吳 → 廣島 → 天神川", carrier: "JR 吳線 ＋ 山陽本線", time_window: "待填（約15:00）", duration: "約35分", priority: "flex", priority_label: "自由席", note: "天神川站步行 5 分即達 AEON MALL 廣島府中。" },
    { kind: "local", day_date: "2026-12-25", direction: "去程", route: "廣島 → 宮島口 → 宮島", carrier: "JR 山陽本線 ＋ 宮島渡輪", time_window: "待填（09:30前登島）", duration: "約40分", priority: "flex", priority_label: "刷IC卡", note: "直接刷 Suica/ICOCA（含渡輪與訪問稅 ¥100）。" },
    { kind: "local", day_date: "2026-12-25", direction: "回程", route: "宮島 → 宮島口 → 廣島", carrier: "宮島渡輪 ＋ JR 山陽本線", time_window: "待填（17:15後）", duration: "約40分", priority: "flex", priority_label: "刷IC卡", note: "賞完 16:46 退潮夕陽大鳥居後返廣島站。" }
  ];

  const bookings = rawBookings.map((b, idx) => Object.assign({
    id: makeUuid(),
    trip_id: tripId,
    status: "未預訂",
    seat_or_code: "",
    attachment_url: "",
    sort_order: idx + 1
  }, b));

  const samplePlaces = [
    {
      id: makeUuid(), owner_id: ownerId || "local", trip_id: tripId, day_date: "2026-12-19",
      city: "廣島", category: "餐飲", meal: "晚餐", name: "お好み村（八昌／あとむ）",
      visit_status: "現場排隊", rating: 0, visit_time: "", url: "", photo_url: "",
      lat: 34.3924, lng: 132.4628,
      note: "2F–4F 整棟都是廣島燒老店，建議帶現金備用"
    },
    {
      id: makeUuid(), owner_id: ownerId || "local", trip_id: tripId, day_date: "2026-12-24",
      city: "廣島", category: "餐飲", meal: "晚餐", name: "かき船 かなわ（水上牡蠣餐廳）",
      visit_status: "尚未訂位", rating: 0, visit_time: "18:30", url: "", photo_url: "",
      lat: 34.3941, lng: 132.4526,
      note: "平安夜晚餐候選！廣島河畔百年老字號牡蠣料理，務必提早訂位"
    },
    {
      id: makeUuid(), owner_id: ownerId || "local", trip_id: tripId, day_date: "2026-12-25",
      city: "宮島", category: "餐飲", meal: "午餐", name: "うえの 穴子飯（宮島口）／牡蠣屋（表參道）",
      visit_status: "現場排隊", rating: 0, visit_time: "", url: "", photo_url: "",
      lat: 34.3125, lng: 132.3033,
      note: "宮島必吃現烤生蠔與蒲燒星鰻飯"
    }
  ];

  return { trip, days, bookings, places: samplePlaces, expenses: [] };
};
