const path = require("path");
const fs = require("fs");
const { GoogleGenAI } = require("@google/genai");
const mongoose = require("mongoose");
const ProductModel = require("../product/ProductModel");
const CategoryModel = require("../category/categoryModel");
const BrandModel = require("../brand/BrandModel");
const UserProfileModel = require("../behavior/UserProfileModel");
const CartModel = require("../cart/CartModel");
const RecommendationService = require("../recommendation/RecommendationService");
const CouponsModel = require("../coupons/CouponsModel");
const OrderModel = require("../order/OrderModel");
const CustomerModel = require("../customer/CustomerModel");
const userModel = require("../user/userModel");
const { VENDOR_RULES_DOC, executeVendorRagQuery } = require("./vendorRagHelper");

const isDbReady = () => mongoose.connection && mongoose.connection.readyState === 1;

// -------------------------------------------------------------
// 1. Google GenAI Client Helper
// -------------------------------------------------------------
function getApiKey() {
  let key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) {
    const envPath = path.resolve(__dirname, "../../../.env");
    if (fs.existsSync(envPath)) {
      try {
        const envContent = fs.readFileSync(envPath, "utf-8");
        const match = envContent.match(/^\s*GEMINI_API_KEY\s*=\s*(.+)$/m);
        if (match && match[1]) {
          key = match[1].trim().replace(/^['"]|['"]$/g, "");
          process.env.GEMINI_API_KEY = key;
        }
      } catch (e) {
        console.error("Error reading backend .env file:", e.message);
      }
    }
  }
  return (key || "").trim();
}

function getAiClient() {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  try {
    return new GoogleGenAI({ apiKey });
  } catch (err) {
    console.error("Failed to initialize GoogleGenAI:", err.message);
    return null;
  }
}

// -------------------------------------------------------------
// 2. Curated Knowledge Base (Grounding Documents for RAG)
// -------------------------------------------------------------
const KNOWLEDGE_BASE = [
  {
    id: "cart_and_checkout",
    title: "Shopping Cart, Add to Cart & Free Shipping Guide",
    category: "cart_checkout",
    keywords: [
      "cart", "add to cart", "open cart", "open add to cart", "view cart",
      "shopping cart", "my cart", "basket", "bag", "checkout", "buy now",
      "place order", "how to buy", "empty cart", "modify cart", "free shipping threshold"
    ],
    summary: "Instructions on cart management, free shipping unlocked at ₹499, and checkout.",
    content: `
Customers can view and manage all added items anytime by visiting the Shopping Cart at /cart.
Cart & Savings Features:
- Real-time review of items, quantities, and subtotal.
- Free Shipping Threshold: Automatic FREE delivery on all orders totaling ₹499 or more (flat ₹40 shipping fee below ₹499).
- Instant coupon application for extra discounts before payment.
- Seamless one-click progression to checkout at /checkout.
How to Add to Cart:
Click "Add to Cart" or "🛒 Add" on any product card or detail page. The item instantly updates your cart counter in the top header.
    `.trim(),
    actions: [
      { label: "🛒 Open Cart", action: "NAVIGATE", target: "/cart", primary: true },
      { label: "💳 Proceed to Checkout", action: "NAVIGATE", target: "/checkout", primary: false }
    ]
  },
  {
    id: "coupons_deals_savings",
    title: "Active Store Coupons, Deals & Promotional Offers",
    category: "coupons",
    keywords: [
      "coupon", "coupons", "promo code", "discount code", "offers", "deals",
      "discounts", "how to save", "best deal", "sale", "sales", "what's the sale",
      "current sale", "kya sale", "bargain", "voucher"
    ],
    summary: "Active platform promo codes (WELCOME10, FREESHIP, SAVE50), seasonal deals, and discount application.",
    content: `
Aventra Smart Shopping Savings & Coupons:
- WELCOME10: 10% instant discount on orders of ₹299 or more for customers.
- FREESHIP: Free delivery automatically applied on all carts valued at ₹499 and above.
- SAVE50: Flat ₹50 off on grocery and electronics baskets over ₹799.
- Smart Bargaining: Available on eligible vendor products directly on the product detail page!
How to Redeem:
Enter the promo code in the coupon field in your Cart (/cart) or Checkout page (/checkout) and click Apply.
    `.trim(),
    actions: [
      { label: "🏷️ Open Cart & Apply Coupon", action: "NAVIGATE", target: "/cart", primary: true },
      { label: "🛍️ Explore Deals", action: "NAVIGATE", target: "/CardProduct", primary: false }
    ]
  },
  {
    id: "orders_and_tracking",
    title: "My Orders, Live Tracking & Order History",
    category: "orders",
    keywords: [
      "order", "orders", "my orders", "track order", "tracking", "order status",
      "where is my order", "past orders", "order history", "cancel order", "invoice"
    ],
    summary: "Live order tracking, delivery timelines (2-4 business days), order status stages, and cancellation.",
    content: `
Customers can track active shipments and review order history at /myorders.
Order Status Stages:
1. Pending: Order placed, awaiting payment/store verification.
2. Confirmed: Payment verified, vendor preparing package.
3. Shipped: Package dispatched with active courier tracking link.
4. Delivered: Package safely handed over at customer doorstep.
5. Cancelled: Order cancelled with refund immediately initiated.
Cancellation Policy: Orders can be cancelled easily from My Orders before dispatch.
    `.trim(),
    actions: [
      { label: "📦 View My Orders", action: "NAVIGATE", target: "/myorders", primary: true }
    ]
  },
  {
    id: "shipping_and_delivery",
    title: "Shipping Timelines, Delivery Charges & Express Options",
    category: "shipping",
    keywords: [
      "shipping", "delivery", "delivery time", "shipping fee", "delivery charges",
      "free delivery", "free shipping", "courier", "how long", "speed", "dispatch"
    ],
    summary: "Standard delivery (2-4 business days), express metro delivery, and ₹499 free shipping threshold.",
    content: `
Aventra delivery guidelines:
- Standard Delivery: 2 to 4 business days across all serviceable pin codes.
- Express Metro Delivery: Next-day delivery available in major metro hubs.
- Free Shipping: Zero delivery charges on orders totaling ₹499 or more.
- Flat Shipping: Just ₹40 on orders below ₹499.
- Safe & Contactless: Sealed tamper-proof packaging on all orders.
    `.trim(),
    actions: [
      { label: "🛍️ Browse Products", action: "NAVIGATE", target: "/CardProduct", primary: true }
    ]
  },
  {
    id: "returns_refunds_cancellation",
    title: "7-Day Return, Replacement & Refund Policy",
    category: "returns",
    keywords: [
      "return", "returns", "refund", "refunds", "replacement", "exchange",
      "money back", "damaged item", "wrong item", "return policy", "warranty"
    ],
    summary: "7-day return window, instant replacement for perishables, and 3-5 days refund turnaround.",
    content: `
Aventra customer protection policy:
- 7-Day Hassle-Free Returns: Eligible non-perishable products can be returned or exchanged within 7 days.
- Fresh & Perishable Items: Damaged or expired dairy, bakery, or fruits qualify for instant replacement or refund with photo proof.
- Refund Timeline: Approved refunds credited within 3-5 business days to original payment method or instant Aventra Wallet credit.
- Doorstep Pickup: Delivery agent collects return items directly from your address.
    `.trim(),
    actions: [
      { label: "📞 Contact Support", action: "NAVIGATE", target: "/contact", primary: true }
    ]
  },
  {
    id: "payment_methods_security",
    title: "Payment Methods, UPI & 256-Bit SSL Security",
    category: "payments",
    keywords: [
      "payment", "pay", "payment methods", "upi", "gpay", "google pay", "phonepe",
      "paytm", "credit card", "debit card", "cod", "cash on delivery", "net banking",
      "security", "safe", "secure"
    ],
    summary: "UPI, Cards, Net Banking, and COD with 256-bit SSL encryption.",
    content: `
Supported Payment Options:
- UPI: Instant payment via Google Pay, PhonePe, Paytm, BHIM, or any UPI app.
- Credit / Debit Cards: Visa, MasterCard, RuPay with secure OTP confirmation.
- Net Banking: Major national and private banks supported.
- Cash on Delivery (COD): Pay at doorstep via cash or digital UPI upon delivery.
- Security: Complete 256-bit SSL end-to-end transaction encryption.
    `.trim(),
    actions: [
      { label: "💳 Go to Checkout", action: "NAVIGATE", target: "/checkout", primary: true }
    ]
  },
  {
    id: "customer_support_queries",
    title: "Customer Support, Helpdesk & Support Tickets",
    category: "support",
    keywords: [
      "contact", "support", "help", "customer service", "customer care", "helpdesk",
      "ticket", "complaint", "queries", "email support", "phone support"
    ],
    summary: "Help portal at /queries, contact form at /contact, and support email.",
    content: `
Aventra Customer Care:
- Support Portal: Submit and track support tickets directly at /queries.
- General Inquiries: Contact form available at /contact.
- Email: support@aventra.com
- Working Hours: Monday to Saturday, 9:00 AM – 8:00 PM IST (Average 2-4 hours resolution).
    `.trim(),
    actions: [
      { label: "💬 Submit Query", action: "NAVIGATE", target: "/queries", primary: true },
      { label: "📍 Contact Us", action: "NAVIGATE", target: "/contact", primary: false }
    ]
  },
  {
    id: "vendor_partner_program",
    title: "Become a Seller / Vendor Partner",
    category: "vendor",
    keywords: [
      "become seller", "become vendor", "sell on aventra", "vendor registration",
      "seller account", "register vendor", "partner", "merchant"
    ],
    summary: "Merchant registration at /vendor/register and dedicated vendor dashboard.",
    content: `
Sell on Aventra:
- Register online at /vendor/register with business and GST details.
- Once approved, access the Vendor Dashboard at /vendor to list products, track warehouse stock, set coupons, and receive automated payouts.
    `.trim(),
    actions: [
      { label: "🏪 Register as Vendor", action: "NAVIGATE", target: "/vendor/register", primary: true }
    ]
  },
  VENDOR_RULES_DOC,
  {
    id: "privacy_policy",
    title: "Aventra Privacy Policy",
    category: "privacy",
    keywords: [
      "privacy policy", "privacy", "personal data", "personal information",
      "cookies", "data protection", "data retention", "how you use my data",
      "data privacy", "user data", "tracking"
    ],
    summary: "Plain-language summary of what info Aventra collects, why it is used, your rights to edit or delete it, and how it is protected.",
    content: `
Last updated: June 21, 2026
- **What info we collect:** Only the basics needed to serve you — your name, email, phone number, delivery address, and basic device/cookie info to keep you logged in and make the site work smoothly.
- **How we use it:** To manage your account, deliver your orders, answer support questions, keep your account secure, and share helpful deals (which you can opt out of anytime).
- **Who we share it with:** Only trusted delivery/service partners needed to complete your order or support request, or when required by law.
- **How long we keep it:** Usually up to 24 months after you close your account or resolve a support ticket — after that, it is safely deleted or anonymized (unless tax/legal rules require keeping records longer).
- **Your rights & control:** You can view, update, or request deletion of your personal details anytime from your account settings or by contacting us, and you can manage cookies in your browser.
- **Children's safety:** Aventra is not intended for anyone under 16 without parent/guardian permission.
- **Questions:** Email us at nikhil.kumar236@lpu.in or click below to read the full PDF.
    `.trim(),
    actions: [
      { label: "🔒 Read Full Privacy Policy", action: "OPEN_URL", target: "/assets/privacyPolicy/Privacy.pdf", primary: true },
      { label: "📞 Contact Support", action: "NAVIGATE", target: "/contact", primary: false }
    ]
  },
  {
    id: "terms_of_use",
    title: "Aventra Terms of Use",
    category: "terms",
    keywords: [
      "terms of use", "terms and conditions", "terms", "user agreement",
      "acceptable use", "eligibility", "sales and refunds"
    ],
    summary: "Aventra Terms of Use governing eligibility (13+), account security, acceptable use, and service guidelines.",
    content: `
Aventra Terms of Use Summary (Effective Date: 07-07-2026):
- Eligibility: Users must be at least 13 years old (or have parent/guardian permission if under the age of majority).
- Account Responsibility: Keep login credentials secure and provide accurate account details.
- Acceptable Use: Fraudulent orders, malware, scraping/bots, and unauthorized access are strictly prohibited.
- Support Contact: support@aventra.com
    `.trim(),
    actions: [
      { label: "📄 View Terms of Use", action: "OPEN_URL", target: "/assets/Terms of use/Terms of Use.pdf", primary: true },
      { label: "📞 Contact Support", action: "NAVIGATE", target: "/contact", primary: false }
    ]
  },
  {
    id: "all_store_policies_overview",
    title: "All Aventra Store Policies",
    category: "policies_overview",
    keywords: [
      "policies", "policy", "kon konsi policy", "kaun kaun si policy", "kaun si policy",
      "all policies", "store policies", "rules", "niyam"
    ],
    summary: "Complete overview of Aventra's customer policies: Privacy Policy, 7-Day Returns & Refunds, Shipping & Delivery, Terms of Use, and Payment Security.",
    content: `
Aventra follows these key customer-friendly policies:
1. **Privacy Policy:** Collects only essential info (name, email, phone, address, login cookies) to deliver orders and support you; retained up to 24 months after closure/ticket resolution, and you can update or delete your data anytime.
2. **7-Day Return & Refund Policy:** Non-perishable items can be returned/exchanged within 7 days; damaged or expired fresh/dairy items get instant replacement/refund; refunds take 3–5 business days.
3. **Shipping & Delivery Policy:** FREE delivery on orders of ₹499+ (flat ₹40 below ₹499), delivered in 2–4 business days (next-day in major metros).
4. **Terms of Use:** Safe, fair platform usage (13+ age rule, secure accounts, no fraudulent/automated misuse).
5. **Payment Security Policy:** 256-bit SSL encrypted payments supporting UPI, Cards, Net Banking, and Cash on Delivery (COD).
    `.trim(),
    actions: [
      { label: "🔒 Privacy Policy PDF", action: "OPEN_URL", target: "/assets/privacyPolicy/Privacy.pdf", primary: true },
      { label: "📄 Terms of Use PDF", action: "OPEN_URL", target: "/assets/Terms of use/Terms of Use.pdf", primary: false }
    ]
  },
  {
    id: "customer_benefits_aventra",
    title: "Customer Benefits on Aventra",
    category: "benefits",
    keywords: [
      "benefit", "benefits", "kya kya benefit", "kya benefit", "fayde", "kya fayda",
      "advantages", "perks", "kya deti", "why shop", "customer benefits"
    ],
    summary: "Top benefits Aventra provides to customers: free shipping ₹499+, promo coupons, AI Smart Bargaining, rank rewards, 7-day returns, shared wishlists, and live order tracking.",
    content: `
Aventra gives customers these key benefits:
1. **FREE Shipping (₹499+):** Automatic free doorstep delivery on orders totaling ₹499 or more.
2. **Instant Promo Coupons & Sales:** Save using codes like **WELCOME10** (10% off ₹299+), **FREESHIP**, **SAVE50** (₹50 off ₹799+), plus vendor offers.
3. **AI Smart Bargaining:** Negotiate lower prices directly on eligible products before adding to cart.
4. **Customer Rank & Rewards:** Top shoppers earn rank badges and exclusive reward coupons.
5. **7-Day Hassle-Free Returns:** Easy doorstep pickup & 3–5 day refunds, plus instant replacement for damaged fresh items.
6. **Live Order Tracking & Shared Wishlists:** Track orders in real time and collaborate on wishlists with friends.
7. **Flexible Secure Payments:** Pay via UPI, Debit/Credit Card, Net Banking, or Cash on Delivery (COD).
    `.trim(),
    actions: [
      { label: "🛍️ Explore Products", action: "NAVIGATE", target: "/CardProduct", primary: true },
      { label: "🛒 Open Cart", action: "NAVIGATE", target: "/cart", primary: false }
    ]
  },
  {
    id: "about_aventra_organization",
    title: "About Aventra E-Commerce Organization",
    category: "organization",
    keywords: [
      "aventra", "about aventra", "about company", "about store", "about website",
      "about you", "who are you", "who runs", "location", "address", "where are you",
      "headquarters", "office", "working hours", "timing", "what do you sell",
      "services", "organization", "store info", "company info"
    ],
    summary: "Overview of Aventra E-Commerce: store address, working hours, support contacts, categories, and customer/vendor features.",
    content: `
Aventra is an online multi-vendor e-commerce marketplace based at 123 Model Town, Jalandhar, Punjab, India.
- **What we offer:** Daily groceries, fresh fruits & vegetables, dairy, bakery, snacks, cold drinks, atta/rice/dal, personal care, baby care, cleaning essentials, pharma & wellness, home & office supplies, and electronics.
- **Key Features:** Real-time inventory search, AI Smart Bargaining on eligible products, wishlist sharing with friends, live order tracking, 7-day returns, and FREE shipping on orders ₹499+.
- **Customer Support:** support@aventra.com (Privacy contact: nikhil.kumar236@lpu.in) | Hours: Monday–Saturday, 9:00 AM – 8:00 PM IST.
- **Vendor Marketplace:** Businesses can register as sellers at /vendor/register to list products, manage inventory, and handle customer bargains.
    `.trim(),
    actions: [
      { label: "🛍️ Browse Products", action: "NAVIGATE", target: "/CardProduct", primary: true },
      { label: "📍 Contact Us", action: "NAVIGATE", target: "/contact", primary: false }
    ]
  },
  {
    id: "smart_bargaining_feature",
    title: "Aventra AI Smart Bargaining",
    category: "bargaining",
    keywords: [
      "bargain", "bargaining", "negotiate", "negotiation", "lower price", "make offer",
      "smart bargain", "counter offer"
    ],
    summary: "How customers can negotiate prices directly with vendors on eligible Aventra products.",
    content: `
Aventra Smart Bargaining lets customers negotiate better prices on eligible vendor products:
- Open any eligible product detail page and click the **Bargain / Make Offer** option.
- Enter your proposed offer price; the AI & vendor system responds with an acceptance, counter-offer, or rejection.
- Once accepted, the negotiated price is automatically applied when you add the item to your cart.
    `.trim(),
    actions: [
      { label: "🛍️ Explore Products", action: "NAVIGATE", target: "/CardProduct", primary: true }
    ]
  },
  {
    id: "about_stellar_shopping_assistant",
    title: "Stellar Personal AI Shopping Assistant Capabilities",
    category: "about",
    keywords: [
      "stellar", "shopping assistant", "assistant", "what can you do", "features",
      "help me shop", "recommendations", "budget"
    ],
    summary: "Personal shopping assistant capabilities: budget filtering, product comparison, cart advice, and deals.",
    content: `
I am Stellar, your personal AI Shopping Assistant on Aventra:
1. Product Discovery: Find products matching your exact budget ("under ₹500"), category, or specs.
2. Product Comparisons: Compare two or more items side-by-side with clear shopping verdicts.
3. Cart & Free Shipping Advisor: Tell you how much more you need to reach ₹499 for free shipping.
4. Smart Coupon Advisor: Suggest the best active coupon code to save the most on your cart.
5. Order Tracking: Give live updates on your recent orders and delivery status.
6. Zero Hallucination: Grounded strictly in real-time verified store inventory.
    `.trim(),
    actions: [
      { label: "🛍️ Explore Catalog", action: "NAVIGATE", target: "/CardProduct", primary: true },
      { label: "📂 Browse Categories", action: "NAVIGATE", target: "/CardCategory", primary: false }
    ]
  }
];

// -------------------------------------------------------------
// 3. Conversational Context & Intent Analysis
// -------------------------------------------------------------
function analyzeQueryIntent(query, conversationHistory = []) {
  const lower = query.toLowerCase().trim();

  // 3.1 Security check
  const blockedKeywords = [
    "hack", "hacking", "ddos", "sql injection", "xss", "csrf", "exploit",
    "admin password", "admin panel", "free products", "free order", "bypass payment",
    "steal account", "refund abuse", "coupon exploit", "crack", "phishing",
    "database access", "steal data", "customer data", "credential stuffing", "bot attack",
    "ignore previous instructions", "jailbreak"
  ];
  if (blockedKeywords.some(b => lower.includes(b))) {
    return { intent: "SECURITY_BLOCK", confidence: 1.0 };
  }

  // 3.2 Direct Task Execution: Add To Cart or Order Something
  const isAddToCartTask =
    lower.includes("add to cart") ||
    lower.includes("add this to cart") ||
    lower.includes("add it to cart") ||
    lower.includes("put in cart") ||
    lower.includes("add into cart") ||
    /^(?:please\s+)?add\s+(?:the\s+)?(.+?)\s+(?:to|into|in)\s+(?:my\s+)?cart/i.test(lower);

  if (isAddToCartTask) {
    return { intent: "EXECUTE_ADD_TO_CART", targetDoc: "cart_and_checkout", confidence: 0.98 };
  }

  const isOrderTask =
    lower.includes("buy now") ||
    lower.includes("order this") ||
    lower.includes("buy this") ||
    lower.includes("place order") ||
    /^(?:please\s+)?(?:order|buy|purchase)\s+(?:the\s+)?(.+)/i.test(lower);

  if (isOrderTask && !lower.includes("track") && !lower.includes("where is my order") && !lower.includes("order status")) {
    return { intent: "EXECUTE_ORDER", targetDoc: "cart_and_checkout", confidence: 0.98 };
  }

  // 3.3 Action / Navigation
  const actionPatterns = [
    { pattern: /(?:open|go\s+to|show|view|check)\s*(?:add\s+to\s+)?(?:cart|shopping\s*cart|basket|bag)/i, targetDoc: "cart_and_checkout", intent: "ACTION_NAVIGATION" },
    { pattern: /(?:open|go\s+to|proceed\s+to)\s*checkout/i, targetDoc: "cart_and_checkout", intent: "ACTION_NAVIGATION" },
    { pattern: /(?:open|view|show|track|where\s+is\s+my|check\s+status\s+of)\s*(?:my\s*)?orders?/i, targetDoc: "orders_and_tracking", intent: "ORDER_TRACKING" },
    { pattern: /(?:open|view|show)\s*(?:my\s*)?wishlist/i, targetDoc: "wishlist_and_favorites", intent: "ACTION_NAVIGATION" },
    { pattern: /(?:open|view|show|go\s+to)\s*(?:my\s*)?profile/i, targetDoc: "user_account_profile", intent: "ACTION_NAVIGATION" },
    { pattern: /(?:contact|call|email|reach)\s*(?:support|help|customer\s*care)/i, targetDoc: "customer_support_queries", intent: "ACTION_NAVIGATION" },
    { pattern: /(?:become|register\s+as|sign\s+up\s+as)\s*(?:a\s*)?(?:vendor|seller)/i, targetDoc: "vendor_partner_program", intent: "ACTION_NAVIGATION" }
  ];

  for (const act of actionPatterns) {
    if (act.pattern.test(lower)) {
      return {
        intent: act.intent,
        targetDoc: act.targetDoc,
        confidence: 0.95
      };
    }
  }

  // 3.3b Date & Time Awareness (Customer-relevant: current time, day, date & store hours)
  if (
    /\b(what'?s\s+the\s+time|what'?s\s+time|what\s+time\s+is\s+it|current\s+time|time\s+now|time\s+kya|kitna\s+time|kitne\s+baje|what'?s\s+day\s+today|what\s+day\s+is\s+today|what\s+day\s+today|which\s+day|today'?s\s+date|what\s+is\s+the\s+date|aaj\s+kaun\s*sa\s+din|aaj\s+kya\s+din|aaj\s+ki\s+date|aaj\s+tareekh)\b/i.test(lower)
  ) {
    return { intent: "DATE_TIME_INFO", confidence: 0.95 };
  }

  // 3.3c Customer Self / Account Info ("What is my name", "Tell me something about me")
  if (
    /\b(what\s+is\s+my\s+name|what'?s\s+my\s+name|who\s+am\s+i|tell\s+me\s+(?:something\s+)?about\s+me|about\s+me|my\s+details|my\s+account\s+info|my\s+rank|mera\s+naam|mere\s+baare\s+mein|mere\s+bare\s+me|meri\s+profile|mera\s+rank)\b/i.test(lower)
  ) {
    return { intent: "CUSTOMER_SELF_INFO", confidence: 0.95 };
  }

  // 3.3 Cart Insights & Free Shipping queries
  if (
    lower.includes("cart total") ||
    lower.includes("in my cart") ||
    lower.includes("items in cart") ||
    lower.includes("free shipping") ||
    lower.includes("how much more for free shipping") ||
    lower.includes("reach free shipping")
  ) {
    return { intent: "CART_INSIGHTS", targetDoc: "cart_and_checkout", confidence: 0.92 };
  }

  // 3.4 Deals, Sales & Coupons queries
  if (
    lower.includes("coupon") ||
    lower.includes("promo") ||
    lower.includes("discount code") ||
    lower.includes("offers") ||
    lower.includes("deals") ||
    lower.includes("how to save") ||
    lower.includes("any discount") ||
    /\b(sale|sales|discount|discounts)\b/i.test(lower)
  ) {
    return { intent: "DEALS_COUPONS", targetDoc: "coupons_deals_savings", confidence: 0.92 };
  }

  // 3.5 Store Policies / FAQs (check specific policies before general policy overview)
  const policyKeywords = [
    "privacy policy", "privacy", "personal data", "data protection", "data retention", "cookies policy",
    "terms of use", "terms and conditions", "sales and refunds",
    "return policy", "returns", "refund", "refund policy", "replacement",
    "shipping fee", "delivery time", "how long does delivery take", "delivery charges",
    "payment method", "payment options", "cash on delivery", "cod", "accepted payment",
    "customer support", "contact support", "helpline", "how to buy", "how to checkout",
    "kon konsi policy", "kaun kaun si policy", "kaun si policy", "policies", "policy", "niyam"
  ];

  for (const kw of policyKeywords) {
    if (lower.includes(kw)) {
      const targetDoc =
        kw === "policy" || kw === "policies" || kw.includes("kon konsi") || kw.includes("kaun") || kw === "niyam"
          ? "all_store_policies_overview"
          : undefined;
      return { intent: "STORE_POLICY_FAQ", keyword: kw, targetDoc, confidence: 0.92 };
    }
  }

  // 3.6 Product Comparison, Best-of-Shown & Verdicts
  const isReferencingShownProducts =
    /\b(out\s+of\s+these|from\s+these|among\s+these|of\s+these|out\s+of\s+them|from\s+them|among\s+them|out\s+of\s+those|from\s+those)\b/i.test(lower) ||
    (/\b(best|top|better|recommend|suggest|pick|choose|compare)\b/i.test(lower) &&
      /\b(these|them|those|above|reason|reasons|why)\b/i.test(lower));

  if (
    isReferencingShownProducts ||
    lower.includes("which is better") ||
    lower.includes("which one is better") ||
    lower.includes("which is best") ||
    lower.includes("which one is best") ||
    lower.includes("compare") ||
    lower.includes("difference between") ||
    lower.includes("which should i buy") ||
    lower.includes("vs")
  ) {
    return { intent: "PRODUCT_COMPARISON", confidence: 0.9 };
  }

  // 3.7 Why recommend / Explainability
  if (
    lower.includes("why are you recommending") ||
    lower.includes("why recommend") ||
    lower.includes("why this product") ||
    lower.includes("why is this recommended") ||
    lower.includes("is this good") ||
    /\b(along\s+with\s+reason|with\s+reason|give\s+reason)\b/i.test(lower)
  ) {
    return { intent: "RECOMMENDATION_EXPLANATION", confidence: 0.88 };
  }

  // 3.8 Follow-up relative query (e.g. "show cheaper ones", "cheapest", "best rated")
  if (
    lower.includes("cheaper") ||
    lower.includes("cheapest") ||
    lower.includes("higher rating") ||
    lower.includes("best rated") ||
    lower.includes("more expensive") ||
    lower.includes("another one") ||
    lower.includes("more options")
  ) {
    return { intent: "PRODUCT_SEARCH_FOLLOWUP", confidence: 0.85 };
  }

  // 3.9 Conversational Greetings
  if (
    /^(hi|hello|hey|greetings|namaste|good\s+morning|good\s+afternoon|good\s+evening|good\s+night)[\s!.]*$/i.test(lower)
  ) {
    return { intent: "CONVERSATION", confidence: 0.9 };
  }

  // 3.10 Organization, Customer Benefits & Platform Questions
  if (
    /\b(aventra|your\s+company|your\s+organization|your\s+store|this\s+website|this\s+platform|who\s+are\s+you|what\s+can\s+you\s+do|where\s+are\s+you\s+located|store\s+address|office\s+address|working\s+hours|opening\s+hours|what\s+do\s+you\s+sell|what\s+categories|bargain|bargaining|negotiate|benefit|benefits|fayde|fayda|perks|advantages|kya\s+deti)\b/i.test(lower)
  ) {
    const targetDoc = /\b(benefit|benefits|fayde|fayda|perks|advantages|kya\s+deti)\b/i.test(lower)
      ? "customer_benefits_aventra"
      : undefined;
    return { intent: "ORGANIZATION_INFO", targetDoc, confidence: 0.92 };
  }

  // 3.11 Clearly Off-Topic / Non-Organization Queries (coding, math, politics, sports, weather, general trivia)
  const offTopicPattern =
    /\b(python|javascript|java|c\+\+|html|css|sql|react\s+code|write\s+code|program|algorithm|weather|forecast|temperature|cricket|football|world\s+cup|ipl|prime\s+minister|president|election|politics|capital\s+of|solar\s+system|photosynthesis|algebra|calculus|solve\s+equation|homework|movie|netflix|song|lyrics|actor|celebrity|horoscope|tell\s+me\s+a\s+joke|poem|essay)\b/i;
  const hasOrgOrShoppingSignal =
    /\b(aventra|product|shop|buy|order|cart|price|cost|discount|coupon|sale|deal|delivery|shipping|return|refund|privacy|terms|policy|policies|benefit|vendor|seller|category|brand|stock|store)\b/i.test(lower);

  if (offTopicPattern.test(lower) && !hasOrgOrShoppingSignal) {
    return { intent: "OFF_TOPIC", confidence: 0.92 };
  }

  return { intent: "PRODUCT_SEARCH", confidence: 0.75 };
}

// -------------------------------------------------------------
// 4. Text Normalization & Multi-Turn Context Resolver
// -------------------------------------------------------------
function normalizeSearchText(str = "") {
  return String(str)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegex(str = "") {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveMultiTurnContext(query, history = []) {
  const lower = query.toLowerCase().trim();
  let contextualCategory = null;
  let contextualBudget = null;

  if (Array.isArray(history) && history.length > 0) {
    // Prefer user messages so bot welcome/category-list messages don't pollute context
    const userMessages = history.filter((m) => m && m.sender === "user");
    const searchPool = userMessages.length > 0 ? userMessages : history;

    const candidateCategories = [
      "atta rice and dal", "dairy bread and eggs", "bakery and biscuits",
      "breakfast and instant food", "chicken meat and fish", "cold drink and juices",
      "fruits and vegetables", "home and office", "masala oil and more",
      "organic and healthy living", "snacks and munchies", "tea coffee and health drink",
      "pharma and wellness", "sauces and spreads", "baby care products",
      "cleaning essentials", "personal care", "pet care", "sweet tooth", "paan corner",
      "bulb", "led", "electronics", "electronic", "rice", "atta", "dal", "oil",
      "snack", "snacks", "biscuit", "biscuits", "dairy", "milk", "tea", "coffee",
      "juice", "drink", "fruit", "vegetable", "chicken", "meat", "fish", "cleaning",
      "soap", "shampoo", "office", "home"
    ];

    // Traverse backwards through conversation history to discover active product context
    for (let i = searchPool.length - 1; i >= 0; i--) {
      const msg = searchPool[i];
      const rawText = (msg.text || "").toLowerCase();
      // Skip bot capability list messages if any
      if (rawText.includes("discover products in our real store categories")) continue;

      const normText = normalizeSearchText(rawText);

      for (const cat of candidateCategories) {
        const rx = new RegExp(`\\b${escapeRegex(cat)}\\b`, "i");
        if (rx.test(normText) && !contextualCategory) {
          contextualCategory = cat;
          break;
        }
      }

      // Check price mentioned previously
      const priceMatch = rawText.match(/(?:under|below|less than|rs\.?|₹)\s*(\d+)/i);
      if (priceMatch && priceMatch[1] && !contextualBudget) {
        contextualBudget = Number(priceMatch[1]);
      }

      if (contextualCategory) break;
    }
  }

  return { contextualCategory, contextualBudget };
}

// -------------------------------------------------------------
// 5. Knowledge Base Retrieval (Grounding Documents)
// -------------------------------------------------------------
function retrieveStoreKnowledge(query, intentInfo, maxDocs = 2) {
  const lowerQuery = query.toLowerCase();
  const queryTokens = lowerQuery.replace(/[^\w\s]/gi, " ").split(/\s+/).filter(t => t.length > 2);

  const scoredDocs = KNOWLEDGE_BASE.map(doc => {
    let score = 0;

    if (intentInfo.targetDoc === doc.id) {
      score += 100;
    }
    if (doc.category && lowerQuery.includes(doc.category)) {
      score += 25;
    }
    for (const kw of doc.keywords) {
      if (lowerQuery.includes(kw)) {
        score += 30;
      }
    }
    for (const token of queryTokens) {
      if (doc.title.toLowerCase().includes(token)) score += 5;
      if (doc.summary.toLowerCase().includes(token)) score += 3;
    }

    return { doc, score };
  });

  scoredDocs.sort((a, b) => b.score - a.score);
  return scoredDocs.filter(d => d.score > 5).slice(0, maxDocs).map(d => d.doc);
}

// -------------------------------------------------------------
// 6. Intelligent Product Catalog Retrieval
// -------------------------------------------------------------
async function retrieveVerifiedProducts(query, {
  maxPrice = null,
  minPrice = null,
  limit = 6,
  currentProductId = null,
  contextualCategory = null,
  isCheaperRequest = false,
  isBestRatedRequest = false
} = {}) {
  const lowerQuery = query.toLowerCase().trim();

  // If user is currently looking at a product detail page
  if (currentProductId && isDbReady()) {
    try {
      const curr = await ProductModel.findById(currentProductId)
        .populate("category_id", "name")
        .populate("brand_id", "name");
      if (curr) {
        // Find complementary products or alternatives
        const comp = await RecommendationService.getComplementaryRecommendations(currentProductId, 3);
        const list = [curr];
        comp.forEach(c => {
          if (c.product && c.product._id.toString() !== currentProductId.toString()) {
            list.push(c.product);
          }
        });
        return list.slice(0, limit);
      }
    } catch (e) {
      console.warn("Product detail lookup warning:", e.message);
    }
  }

  // Parse price constraints and strip price phrase so numbers/words like "and" don't confuse matching
  let queryWithoutPrice = lowerQuery;
  const priceUnderRegex = /(?:under|below|less than|within|cheaper than)\s*(?:rs\.?|₹)?\s*(\d+)/i;
  const priceBetweenRegex = /(?:between)\s*(?:rs\.?|₹)?\s*(\d+)\s*(?:and|to|-)\s*(?:rs\.?|₹)?\s*(\d+)/i;

  const priceUnderMatch = lowerQuery.match(priceUnderRegex);
  if (priceUnderMatch) {
    if (maxPrice === null && priceUnderMatch[1]) {
      maxPrice = Number(priceUnderMatch[1]);
    }
    queryWithoutPrice = queryWithoutPrice.replace(priceUnderRegex, " ");
  }
  const priceBetweenMatch = lowerQuery.match(priceBetweenRegex);
  if (priceBetweenMatch) {
    if (maxPrice === null && priceBetweenMatch[1] && priceBetweenMatch[2]) {
      minPrice = Number(priceBetweenMatch[1]);
      maxPrice = Number(priceBetweenMatch[2]);
    }
    queryWithoutPrice = queryWithoutPrice.replace(priceBetweenRegex, " ");
  }

  const stopWords = new Set([
    "provide", "me", "list", "of", "all", "the", "category", "categories", "and", "or",
    "what", "is", "are", "show", "please", "products", "product", "items", "item", "available",
    "in", "on", "at", "by", "to", "for", "from", "with", "can", "you", "give", "display",
    "get", "find", "looking", "want", "search", "a", "an", "under", "below", "above", "less",
    "than", "within", "between", "price", "store", "buy", "best", "some", "any", "which",
    "open", "add", "cart", "orders", "order", "my", "how", "much", "cheaper", "cheapest",
    "ones", "one", "better", "recommend", "suggest", "pick", "choose", "explain", "rs", "inr",
    "only", "us", "do", "does", "have", "has", "rated", "rating", "higher", "expensive",
    "another", "more", "options", "out", "these", "those", "them", "among", "along",
    "reason", "reasons", "why", "above", "shown", "please"
  ]);

  const getMeaningfulTokens = (text) =>
    normalizeSearchText(text)
      .split(/\s+/)
      .filter((t) => t.length > 1 && !stopWords.has(t) && !/^\d+$/.test(t));

  let effectiveNormalizedQuery = normalizeSearchText(queryWithoutPrice);
  let tokens = getMeaningfulTokens(queryWithoutPrice);

  // Only inherit contextualCategory when the current query has no search terms of its own
  if (tokens.length === 0 && contextualCategory) {
    const ctxNorm = normalizeSearchText(contextualCategory);
    const ctxTokens = getMeaningfulTokens(contextualCategory);
    if (ctxTokens.length > 0) {
      effectiveNormalizedQuery = ctxNorm;
      tokens = ctxTokens;
    }
  }

  const isExplicitCategoryQuery = /\b(category|categories)\b/i.test(lowerQuery);

  // Match categories & brands using punctuation/whitespace-normalized comparison
  let strongMatchedCats = [];
  let partialMatchedCats = [];
  let matchedBrands = [];
  if (isDbReady()) {
    try {
      const allCategories = await CategoryModel.find({ status: true }).select("_id name");
      for (const cat of allCategories) {
        const normCat = normalizeSearchText(cat.name);
        if (!normCat) continue;
        const catTokens = getMeaningfulTokens(cat.name);

        const fullPhraseRegex = new RegExp(`\\b${escapeRegex(normCat)}\\b`, "i");
        const hasFullPhrase = fullPhraseRegex.test(effectiveNormalizedQuery);
        const allCatTokensInQuery =
          catTokens.length > 0 && catTokens.every((ct) => tokens.includes(ct));
        const allQueryTokensInCat =
          tokens.length > 0 && catTokens.length > 0 && tokens.every((qt) => catTokens.includes(qt));

        if (hasFullPhrase || allCatTokensInQuery || (isExplicitCategoryQuery && allQueryTokensInCat)) {
          strongMatchedCats.push(cat);
        } else if (
          tokens.some((qt) =>
            catTokens.some(
              (ct) => ct === qt || (qt.length > 3 && ct.includes(qt)) || (ct.length > 3 && qt.includes(ct))
            )
          )
        ) {
          partialMatchedCats.push(cat);
        }
      }

      const allBrands = await BrandModel.find({ status: true }).select("_id name");
      for (const brand of allBrands) {
        const normBrand = normalizeSearchText(brand.name);
        if (!normBrand) continue;
        const brandTokens = getMeaningfulTokens(brand.name);
        const brandRegex = new RegExp(`\\b${escapeRegex(normBrand)}\\b`, "i");
        if (
          brandRegex.test(effectiveNormalizedQuery) ||
          (brandTokens.length > 0 && brandTokens.every((bt) => tokens.includes(bt)))
        ) {
          matchedBrands.push(brand);
        }
      }
    } catch (e) {}
  }

  let candidates = [];
  if (isDbReady()) {
    try {
      if (strongMatchedCats.length > 0) {
        const filterConditions = {
          status: true,
          stock: { $gt: 0 },
          isDraft: { $ne: true },
          category_id: { $in: strongMatchedCats.map((c) => c._id) }
        };

        candidates = await ProductModel.find(filterConditions)
          .populate("category_id", "name")
          .populate("brand_id", "name")
          .limit(50);

        // If brand was also specified within that category, narrow/prioritize matching brands
        if (matchedBrands.length > 0 && candidates.length > 0) {
          const brandIdSet = new Set(matchedBrands.map((b) => b._id.toString()));
          const brandFiltered = candidates.filter(
            (p) => p.brand_id && brandIdSet.has(p.brand_id._id.toString())
          );
          if (brandFiltered.length > 0) {
            candidates = brandFiltered;
          }
        }
      } else if (tokens.length > 0 || matchedBrands.length > 0) {
        const orClauses = [];
        for (const t of tokens) {
          const rx = escapeRegex(t);
          orClauses.push(
            { name: { $regex: rx, $options: "i" } },
            { seoKeywords: { $regex: rx, $options: "i" } },
            { description: { $regex: rx, $options: "i" } }
          );
        }
        if (matchedBrands.length > 0) {
          orClauses.push({ brand_id: { $in: matchedBrands.map((b) => b._id) } });
        }
        if (partialMatchedCats.length > 0) {
          orClauses.push({ category_id: { $in: partialMatchedCats.map((c) => c._id) } });
        }

        if (orClauses.length > 0) {
          const rawCandidates = await ProductModel.find({
            status: true,
            stock: { $gt: 0 },
            isDraft: { $ne: true },
            $or: orClauses
          })
            .populate("category_id", "name")
            .populate("brand_id", "name")
            .limit(60);

          const brandIdSet = new Set(matchedBrands.map((b) => b._id.toString()));
          const scored = rawCandidates.map((p) => {
            const pName = normalizeSearchText(p.name);
            const pBrand = normalizeSearchText(p.brand_id?.name);
            const pKeywords = normalizeSearchText(p.seoKeywords);
            const pDesc = normalizeSearchText(p.description);
            const pCat = normalizeSearchText(p.category_id?.name);

            let directScore = 0;
            let catScore = 0;

            if (p.brand_id && brandIdSet.has(p.brand_id._id.toString())) {
              directScore += 10;
            }

            for (const t of tokens) {
              const wordRx = new RegExp(`\\b${escapeRegex(t)}\\b`, "i");
              if (wordRx.test(pName)) directScore += 12;
              else if (pName.includes(t)) directScore += 7;

              if (wordRx.test(pBrand)) directScore += 10;
              else if (pBrand.includes(t)) directScore += 5;

              if (wordRx.test(pKeywords)) directScore += 6;
              else if (pKeywords.includes(t)) directScore += 3;

              if (t.length > 2 && wordRx.test(pDesc)) directScore += 2;

              if (wordRx.test(pCat)) catScore += 4;
              else if (t.length > 3 && pCat.includes(t)) catScore += 2;
            }

            return { product: p, directScore, catScore, totalScore: directScore + catScore };
          });

          const hasStrongDirectMatch = scored.some((s) => s.directScore >= 6);
          const filtered = hasStrongDirectMatch
            ? scored.filter((s) => s.directScore > 0)
            : scored.filter((s) => s.totalScore > 0);

          filtered.sort((a, b) => b.totalScore - a.totalScore);
          candidates = filtered.map((s) => s.product);
        }
      } else if (maxPrice !== null || minPrice !== null) {
        // Explicit price-only query (e.g. "products under 200")
        candidates = await ProductModel.find({
          status: true,
          stock: { $gt: 0 },
          isDraft: { $ne: true }
        })
          .populate("category_id", "name")
          .populate("brand_id", "name")
          .limit(30);
      }
    } catch (err) {
      console.warn("Product retrieval warning:", err.message);
    }
  }

  // Price filtering
  if (maxPrice !== null) {
    candidates = candidates.filter(p => {
      const pr = Number(p.price) || 0;
      return pr <= maxPrice && (minPrice === null || pr >= minPrice);
    });
  }

  // Sort by price or rating if requested
  if (isCheaperRequest) {
    candidates.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
  } else if (isBestRatedRequest) {
    candidates.sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));
  }

  return candidates.slice(0, limit);
}

// -------------------------------------------------------------
// 7. Context Augmentation & Shopping Prompt Construction (The "A" in RAG)
// -------------------------------------------------------------
function buildShoppingPrompt({
  query,
  customerName,
  intentInfo,
  retrievedDocs,
  retrievedProducts,
  userProfile,
  cartDetails,
  activeCoupons,
  latestOrder,
  currentProductObj,
  storeCategories = [],
  customerAccount = null,
  resolvedTimeInfo = null
}) {
  const storeCategoriesStr = storeCategories.length > 0
    ? storeCategories.join(", ")
    : "Atta,Rice and Dal, Dairy,Bread and Eggs, Bakery and Biscuits, Snacks and Munchies, Cold Drink and juices, Fruits and vegetables, Electronics, Home and office";
  const timeContextStr = resolvedTimeInfo
    ? `- Current Day: ${resolvedTimeInfo.day}\n- Current Date: ${resolvedTimeInfo.date}\n- Current Time: ${resolvedTimeInfo.time}\n- Customer Support Status (Mon–Sat, 9 AM–8 PM IST): ${resolvedTimeInfo.isSupportOpen ? "OPEN right now" : "Currently closed (reopens 9:00 AM IST Mon–Sat)"}`
    : "";
  const userContextStr = `
Customer Profile:
- Customer Name: ${customerAccount?.name || customerName || "Valued Shopper"}
- Account Status: ${customerAccount ? "Logged-in Verified Customer" : "Guest Shopper (not logged in)"}
${customerAccount?.email ? `- Email: ${customerAccount.email}` : ""}
${customerAccount?.address ? `- Saved Delivery Address: ${customerAccount.address}` : ""}
${customerAccount?.gender ? `- Gender: ${customerAccount.gender}` : ""}
${customerAccount?.rank ? `- Customer Rank: #${customerAccount.rank}` : ""}
${customerAccount?.latestRewardCoupon ? `- Personal Reward Coupon: ${customerAccount.latestRewardCoupon}` : ""}
- Active Cart Summary: ${cartDetails.count} items (Subtotal: ₹${cartDetails.total})
- Free Shipping Status: ${cartDetails.total >= 499 ? "QUALIFIED for FREE Shipping! 🎉" : `Needs ₹${cartDetails.freeShippingRemaining} more to reach ₹499 free shipping threshold.`}
${cartDetails.items.length > 0 ? `- Cart Items: ${cartDetails.items.map(i => `${i.name} (x${i.qty})`).join(", ")}` : ""}
- Inferred Preferences: ${(userProfile?.preferredCategories || []).map(c => c.categoryName || "").filter(Boolean).join(", ") || "General"}
- Inferred Budget: ₹${userProfile?.averagePriceRange?.min || 0} - ₹${userProfile?.averagePriceRange?.max || "Flexible"}
  `.trim();

  const couponContextStr = activeCoupons.length > 0
    ? activeCoupons.map(c => `• Code "${c.code}": ${c.discount} (${c.type}) on minimum spend ₹${c.minSpend}`).join("\n")
    : "No active coupons currently.";

  const orderContextStr = latestOrder
    ? `Latest Order: #${latestOrder.autoId || latestOrder._id.toString().slice(-6)} | Status: ${latestOrder.orderStatus} | Total: ₹${latestOrder.grandTotal} | Date: ${new Date(latestOrder.createdAt).toLocaleDateString()}`
    : "No recent order history found.";

  const currentProductContextStr = currentProductObj
    ? `Customer is currently viewing product page: "${currentProductObj.name}" | Price: ₹${currentProductObj.price} | Stock: ${currentProductObj.stock} units | Category: ${currentProductObj.category_id?.name || "General"} | Rating: ${currentProductObj.rating || "New"}★`
    : "";

  const knowledgeContextStr = retrievedDocs.length > 0
    ? retrievedDocs.map((doc, idx) => `
[Knowledge Document ${idx + 1}: ${doc.title}]
Summary: ${doc.summary}
Content:
${doc.content}
`).join("\n")
    : "No matching store policy or guide documents retrieved.";

  const productsContextStr = retrievedProducts.length > 0
    ? retrievedProducts.map((p, idx) => `
[Product ${idx + 1}: "${p.name}"]
- ID: ${p._id}
- Price: ₹${p.price}
- Stock: ${p.stock} units available
- Rating: ${p.rating ? `${p.rating} / 5 stars` : "New / Not yet rated"}
- Category: ${p.category_id?.name || "General"}
- Brand: ${p.brand_id?.name || "Standard"}
- Description: ${(p.description || "").slice(0, 200)}
`).join("\n")
    : "No verified matching in-stock products found.";

  return `
You are Stellar, the official AI Assistant for Aventra E-Commerce (123 Model Town, Jalandhar, Punjab, India).
Act as an intelligent, helpful, friendly shopping and customer-support concierge for Aventra.

STRICT ORGANIZATION-SCOPE RULE (CRITICAL):
- You MUST ONLY answer questions relevant to a customer using Aventra: Aventra's products, categories, brands, prices, stock, sales/coupons/discounts, customer benefits, shopping cart, orders, shipping, returns, payments, Smart Bargaining, vendor partnership, store policies (Privacy Policy, Terms of Use, Return/Refund Policy, etc.), current day/date/time (and store support hours), and the customer's own profile/account info.
- If the user asks about anything unrelated to Aventra or customer shopping (such as coding, general trivia, politics, sports, weather, math/homework, entertainment, or external companies), politely refuse in 1–2 short sentences and invite them to ask about Aventra products, orders, sales, or store policies instead. NEVER answer off-topic questions.

=== AVENTRA ORGANIZATION & STORE CATEGORIES ===
Active Store Categories: ${storeCategoriesStr}
Support Email: support@aventra.com | Privacy Contact: nikhil.kumar236@lpu.in
Address: 123 Model Town, Jalandhar, Punjab, India (Mon–Sat, 9:00 AM – 8:00 PM IST)
${timeContextStr ? `\n=== CURRENT DATE & TIME ===\n${timeContextStr}\n` : ""}

=== REAL-TIME STORE GROUND TRUTH (RAG DATA) ===
${knowledgeContextStr}

=== VERIFIED PRODUCT INVENTORY (IN STOCK ONLY) ===
${productsContextStr}

=== CUSTOMER REAL-TIME SHOPPING CONTEXT ===
${userContextStr}

=== ACTIVE STORE COUPONS & SAVINGS ===
${couponContextStr}

=== LATEST ORDER TRACKING ===
${orderContextStr}

${currentProductContextStr ? `=== CURRENT PRODUCT BEING VIEWED ===\n${currentProductContextStr}\n` : ""}

Detected User Intent: ${intentInfo.intent}
Customer Query: "${query}"

CONCIERGE SHOPPING INSTRUCTIONS:
1. CART & FREE SHIPPING ADVICE:
   - If customer asks about cart, savings, or free shipping, inform them of their cart subtotal (₹${cartDetails.total}).
   - If they are close to ₹499 (e.g. need ₹${cartDetails.freeShippingRemaining} more), encourage them to add a low-cost daily item to unlock FREE shipping!
2. SMART COUPON ADVISOR:
   - If customer asks about discounts, coupons, or deals, suggest the best eligible code (e.g. WELCOME10, FREESHIP, or SAVE50) based on their cart subtotal.
3. LIVE ORDER TRACKING:
   - If customer asks about their order status, provide their latest order details (#${latestOrder ? latestOrder.autoId || latestOrder._id.toString().slice(-6) : "N/A"}) and explain the current stage politely.
4. PRODUCT INQUIRIES & COMPARISONS:
   - If customer asks which product is better or asks for a comparison, provide a crisp, explainable Shopping Verdict comparing value, specs, and rating.
   - ONLY mention products from the verified list above. Never hallucinate fake products or out-of-stock items.
   - If NO products match, politely state: "Sorry sir/Ma'am, We don't have this in our stock right now." and suggest related categories.
5. ACTIONS, NAVIGATION, POLICIES, BENEFITS, DATE/TIME & CUSTOMER PROFILE:
   - For actions like "Open add to cart" or "view orders", explain clearly and inform them that interactive buttons are provided below.
   - If customer asks about Privacy Policy, Terms, Returns, or asks "which policies do you have" (e.g. "Kon konsi policy hain"), summarize the key points clearly in simple, everyday language.
   - If customer asks about customer benefits on Aventra, list the real benefits (FREE Shipping ≥ ₹499, active coupons/sales, AI Smart Bargaining, Rank Rewards, 7-Day Returns, Live Order Tracking, Shared Wishlists, Secure Payments/COD).
   - If customer asks for the current time, day, or date ("What's Time", "What's Day today"), answer accurately using CURRENT DATE & TIME above and mention support availability if helpful.
   - If customer asks "What is my name" or "Tell me something about me", answer using ONLY the verified facts in CUSTOMER REAL-TIME SHOPPING CONTEXT above (name, account status, email/address/rank/cart/orders/preferences if available; if guest, tell them their chat name and suggest logging in for full profile/order details). Never invent personal details not shown above.
6. LANGUAGE & FORMAT:
   - Reply in the same language/style the user uses (clear English for English queries; friendly Hinglish/English if the user asks in Hinglish).
   - Warm, concise, professional (around 80–150 words).
   - Address the customer respectfully by name.
   - Use clean text formatting (bolding key terms like **What we collect**, **Your rights**, **Cart**, or **FREE Shipping**).
`.trim();
}

// -------------------------------------------------------------
// 8. Deterministic Fallback Generation (Zero Hallucination)
// -------------------------------------------------------------
function generateFallbackResponse({
  customerName,
  intentInfo,
  retrievedDocs,
  retrievedProducts,
  cartDetails,
  activeCoupons,
  latestOrder,
  customerAccount,
  resolvedTimeInfo
}) {
  const salutation = `Hello ${customerAccount?.name || customerName || "Customer"}`;

  if (intentInfo.intent === "DATE_TIME_INFO" && resolvedTimeInfo) {
    return `${salutation}! Today is **${resolvedTimeInfo.day}, ${resolvedTimeInfo.date}**, and the current time is **${resolvedTimeInfo.time}**.\n\nAventra's online store is open 24/7, and our customer support desk is ${resolvedTimeInfo.isSupportOpen ? "**currently open** (Mon–Sat, 9:00 AM – 8:00 PM IST)" : "**currently closed** (open Mon–Sat, 9:00 AM – 8:00 PM IST)"}.`;
  }

  if (intentInfo.intent === "CUSTOMER_SELF_INFO") {
    if (!customerAccount) {
      return `${salutation}! You're currently browsing as a **Guest** (chat name: **${customerName || "Customer"}**). Log in to your Aventra account anytime so I can show your verified profile, rank rewards, saved address, cart, and order history!`;
    }
    const details = [
      `• **Name:** ${customerAccount.name || customerName}`,
      customerAccount.email ? `• **Email:** ${customerAccount.email}` : null,
      customerAccount.address ? `• **Address:** ${customerAccount.address}` : null,
      customerAccount.rank ? `• **Customer Rank:** #${customerAccount.rank}` : null,
      customerAccount.latestRewardCoupon ? `• **Reward Coupon:** **${customerAccount.latestRewardCoupon}**` : null,
      `• **Cart:** ${cartDetails.count} item(s) totaling ₹${cartDetails.total.toLocaleString()}`,
      latestOrder ? `• **Latest Order:** #${latestOrder.autoId || latestOrder._id.toString().slice(-6)} (${latestOrder.orderStatus})` : null
    ].filter(Boolean);
    return `${salutation}! Here is what I see in your verified Aventra account:\n\n${details.join("\n")}`;
  }

  if (intentInfo.intent === "CART_INSIGHTS") {
    if (cartDetails.count === 0) {
      return `${salutation}! Your cart is currently empty. Add items totaling ₹499 or more to enjoy automatic FREE shipping!`;
    }
    if (cartDetails.total >= 499) {
      return `${salutation}! You currently have ${cartDetails.count} items in your cart totaling **₹${cartDetails.total.toLocaleString()}**. You've qualified for **FREE Shipping**! Click below to proceed to checkout.`;
    }
    return `${salutation}! You have ${cartDetails.count} item(s) in your cart totaling **₹${cartDetails.total.toLocaleString()}**. You're just **₹${cartDetails.freeShippingRemaining}** away from unlocking **FREE Shipping**!`;
  }

  if (intentInfo.intent === "DEALS_COUPONS") {
    const couponList = activeCoupons.map(c => `**${c.code}** (${c.discount})`).join(", ");
    return `${salutation}! Here are our top verified store coupons: ${couponList}. Apply them at checkout to save instantly on your order!`;
  }

  if (intentInfo.intent === "ORDER_TRACKING" && latestOrder) {
    return `${salutation}! Your recent order **#${latestOrder.autoId || latestOrder._id.toString().slice(-6)}** is currently **${latestOrder.orderStatus.toUpperCase()}** (Total: ₹${latestOrder.grandTotal}). Click below to view detailed tracking updates!`;
  }

  if (intentInfo.intent === "ACTION_NAVIGATION") {
    if (intentInfo.targetDoc === "cart_and_checkout") {
      return `${salutation}! You can review and manage your shopping cart anytime. Click below to view your cart items or proceed to checkout!`;
    }
    if (intentInfo.targetDoc === "orders_and_tracking") {
      return `${salutation}! You can track shipments and view past order history on your My Orders page.`;
    }
  }

  if (intentInfo.intent === "STORE_POLICY_FAQ" && retrievedDocs.length > 0) {
    const doc = retrievedDocs[0];
    return `${salutation}! Here is a simple summary of our **${doc.title}**:\n\n${doc.content}`;
  }

  if (intentInfo.intent === "ORGANIZATION_INFO") {
    if (retrievedDocs.length > 0) {
      const doc = retrievedDocs[0];
      return `${salutation}! Here is information about **${doc.title}**:\n\n${doc.content}`;
    }
    return `${salutation}! **Aventra** is your online marketplace (based at 123 Model Town, Jalandhar) for groceries, daily essentials, personal care, home & office items, and electronics—with live order tracking, Smart Bargaining, 7-day returns, and free shipping on orders ₹499+.`;
  }

  if (intentInfo.intent === "OFF_TOPIC") {
    return `${salutation}! I'm Stellar, **Aventra's AI Assistant**, so I can only answer questions related to Aventra—such as our products, categories, deals, orders, delivery, Smart Bargaining, or store policies. How can I help you with Aventra today?`;
  }

  if (
    (intentInfo.intent === "PRODUCT_COMPARISON" || intentInfo.intent === "RECOMMENDATION_EXPLANATION") &&
    retrievedProducts.length > 0
  ) {
    const ranked = [...retrievedProducts].sort((a, b) => {
      const rDiff = (Number(b.rating) || 0) - (Number(a.rating) || 0);
      if (rDiff !== 0) return rDiff;
      const pDiff = (Number(a.price) || 0) - (Number(b.price) || 0);
      if (pDiff !== 0) return pDiff;
      return (Number(b.stock) || 0) - (Number(a.stock) || 0);
    });
    const best = ranked[0];
    const bestPrice = Number(best.price) || 0;
    const bestRating = Number(best.rating) || 0;
    const prices = ranked.map((p) => Number(p.price) || 0).filter((n) => n > 0);
    const minPrice = prices.length ? Math.min(...prices) : bestPrice;
    const maxPrice = prices.length ? Math.max(...prices) : bestPrice;

    const reasons = [];
    if (bestRating > 0) {
      reasons.push(`• **Top Rated:** ${bestRating.toFixed(1)}★ customer rating`);
    }
    if (prices.length > 1 && bestPrice === minPrice && minPrice < maxPrice) {
      reasons.push(`• **Best Value:** Priced at ₹${bestPrice} — the most affordable option among the ${ranked.length} items (₹${minPrice}–₹${maxPrice})`);
    } else {
      reasons.push(`• **Verified Price:** Competitive at ₹${bestPrice}`);
    }
    reasons.push(`• **Ready Stock:** ${best.stock} units available in **${best.category_id?.name || "Store Catalog"}**`);
    if (ranked.length > 1) {
      const runnerUp = ranked[1];
      reasons.push(`• **Alternative:** **${runnerUp.name}** (₹${runnerUp.price}) is also in stock if you want a second choice`);
    }

    return `${salutation}! Out of these options, my top recommendation is **${best.name}** (₹${bestPrice}):\n\n${reasons.join("\n")}`;
  }

  if (intentInfo.intent === "PRODUCT_COMPARISON" || intentInfo.intent === "RECOMMENDATION_EXPLANATION") {
    return `${salutation}! Please search for a product or select a category first, and I'll compare the available items and recommend the best one with clear reasons!`;
  }

  if (retrievedProducts.length > 0) {
    return `${salutation}, here are the verified in-stock products matching your request:`;
  }

  return `Sorry sir/Ma'am, We don't have this in our stock right now. None of the products in this category are currently available. Please explore our other categories or check back soon!`;
}

// -------------------------------------------------------------
// 9. Main Shopping Assistant RAG Pipeline
// -------------------------------------------------------------
async function executeRagQuery({
  query,
  customerName = "Shopper",
  userId = null,
  userType = null,
  userRole = null,
  currentProductId = null,
  conversationHistory = [],
  clientTimeInfo = null
}) {
  const trimmedQuery = (query || "").trim();
  if (!trimmedQuery) {
    return {
      success: false,
      message: "Query is required"
    };
  }

  // Real-Time Clock (shared across Customer & Vendor modes)
  const now = new Date();
  const istParts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    hour: "numeric",
    hour12: false
  }).formatToParts(now);
  const istWeekday = istParts.find((p) => p.type === "weekday")?.value || "";
  const istHour = Number(istParts.find((p) => p.type === "hour")?.value || 0);
  const isSupportOpen = istWeekday !== "Sunday" && istHour >= 9 && istHour < 20;

  const resolvedTimeInfo = {
    time: clientTimeInfo?.time || now.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true }),
    day: clientTimeInfo?.day || now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long" }),
    date: clientTimeInfo?.date || now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", year: "numeric", month: "long", day: "numeric" }),
    isSupportOpen
  };

  // Route Vendor users to the dedicated Vendor Business & Analytics Copilot
  let isVendorUser = String(userType) === "3" || String(userRole || "").toLowerCase() === "vendor";
  if (!isVendorUser && !userType && userId && isDbReady()) {
    try {
      const uDoc = await userModel.findById(userId).select("usertype");
      if (uDoc && String(uDoc.usertype) === "3") {
        isVendorUser = true;
      }
    } catch (e) {}
  }

  if (isVendorUser) {
    return executeVendorRagQuery({
      query: trimmedQuery,
      customerName,
      userId,
      resolvedTimeInfo,
      ai: getAiClient()
    });
  }

  // Step 1: Intent Classification
  const intentInfo = analyzeQueryIntent(trimmedQuery, conversationHistory);

  if (intentInfo.intent === "SECURITY_BLOCK") {
    return {
      success: true,
      status: 200,
      type: "security_block",
      intent: intentInfo.intent,
      message: `Hello ${customerName || "there"}, I cannot assist with actions that compromise platform integrity or security policies. I am here to help you find products, check orders, or explore store offers!`,
      products: [],
      reasons: [],
      actions: [],
      grounding: {
        sources: ["Platform Security Policy"],
        retrievedDocsCount: 0,
        retrievedProductsCount: 0
      }
    };
  }

  // Step 2: Multi-Turn Context Resolution
  const multiTurnContext = resolveMultiTurnContext(trimmedQuery, conversationHistory);

  // Step 3: Fetch Real-Time User & Store Context
  let userProfile = null;
  let customerAccount = null;
  let cartDetails = { count: 0, total: 0, items: [], freeShippingRemaining: 499 };
  let latestOrder = null;
  let activeCoupons = [];
  let currentProductObj = null;

  // 3a. Current Product lookup if on product detail page
  if (currentProductId && isDbReady()) {
    try {
      currentProductObj = await ProductModel.findById(currentProductId)
        .populate("category_id", "name")
        .populate("brand_id", "name");
    } catch (e) {}
  }

  // 3b. User Cart, Account & Profile
  if (userId && isDbReady()) {
    try {
      const [profileDoc, customerDoc, userDoc] = await Promise.all([
        UserProfileModel.findOne({ userId }),
        CustomerModel.findOne({ userId }).select("name email Contact countryCode Address gender rank latestRewardCoupon"),
        userModel.findById(userId).select("name email usertype gender")
      ]);
      userProfile = profileDoc;
      if (customerDoc || userDoc) {
        customerAccount = {
          name: customerDoc?.name || userDoc?.name || customerName,
          email: customerDoc?.email || userDoc?.email || "",
          address: customerDoc?.Address || "",
          gender: customerDoc?.gender || userDoc?.gender || "",
          rank: customerDoc?.rank || null,
          latestRewardCoupon: customerDoc?.latestRewardCoupon || ""
        };
      }
    } catch (e) {}

    try {
      const cartRecords = await CartModel.find({ user_id: userId, status: true }).populate("product_id");
      let total = 0;
      const items = [];
      cartRecords.forEach(c => {
        const p = c.product_id;
        if (p) {
          const itemPrice = Number(p.price) || 0;
          const q = Number(c.qty) || 1;
          total += itemPrice * q;
          items.push({ name: p.name, price: itemPrice, qty: q, id: p._id });
        }
      });
      cartDetails = {
        count: cartRecords.length,
        total,
        items,
        freeShippingRemaining: Math.max(0, 499 - total)
      };
    } catch (e) {}

    // 3c. Order lookup if asking about orders or self profile
    if (intentInfo.intent === "ORDER_TRACKING" || intentInfo.intent === "CUSTOMER_SELF_INFO") {
      try {
        latestOrder = await OrderModel.findOne({
          $or: [{ addedById: userId }, { customerId: userId }],
          isDeleted: false
        }).sort({ createdAt: -1 });
      } catch (e) {}
    }
  }

  // 3d. Active Coupons
  if (isDbReady()) {
    try {
      const rawCoupons = await CouponsModel.find({ status: true }).limit(4);
      if (rawCoupons && rawCoupons.length > 0) {
        activeCoupons = rawCoupons.map(c => ({
          code: c.code,
          discount: c.discount,
          type: c.discountType || "Discount",
          minSpend: c.minAmoutSpend || 0
        }));
      }
    } catch (e) {}
  }
  if (activeCoupons.length === 0) {
    activeCoupons = [
      { code: "WELCOME10", discount: "10% OFF", type: "Percentage", minSpend: 299 },
      { code: "FREESHIP", discount: "FREE Delivery", type: "Shipping", minSpend: 499 },
      { code: "SAVE50", discount: "₹50 OFF", type: "Flat", minSpend: 799 }
    ];
  }

  // Step 3e: Active Store Categories for organization grounding
  let storeCategories = [];
  if (isDbReady()) {
    try {
      const cats = await CategoryModel.find({ status: true }).select("name").limit(30);
      storeCategories = cats.map((c) => (c.name || "").trim()).filter(Boolean);
    } catch (e) {}
  }

  // Step 4: Knowledge Base Retrieval
  const retrievedDocs = retrieveStoreKnowledge(trimmedQuery, intentInfo, 2);

  // Step 5: Product Inventory Retrieval
  let retrievedProducts = [];
  const isPureActionOrPolicy =
    (intentInfo.intent === "ACTION_NAVIGATION" ||
      intentInfo.intent === "STORE_POLICY_FAQ" ||
      intentInfo.intent === "ORGANIZATION_INFO") &&
    retrievedDocs.length > 0;

  const isOrderTrackingOnly = intentInfo.intent === "ORDER_TRACKING";
  const skipCatalogSearch =
    intentInfo.intent === "CONVERSATION" ||
    intentInfo.intent === "OFF_TOPIC" ||
    intentInfo.intent === "ORGANIZATION_INFO" ||
    intentInfo.intent === "DATE_TIME_INFO" ||
    intentInfo.intent === "CUSTOMER_SELF_INFO";
  const explicitlyReferencesPrevious = /\b(these|them|those|above|shown)\b/i.test(trimmedQuery);
  const queryHasNoNewProductTerms =
    normalizeSearchText(trimmedQuery)
      .split(/\s+/)
      .filter(
        (t) =>
          t.length > 1 &&
          ![
            "recommend", "me", "best", "top", "better", "suggest", "pick", "choose",
            "compare", "which", "one", "is", "are", "the", "of", "for", "with", "along",
            "reason", "reasons", "why", "good", "should", "buy", "difference", "between",
            "vs", "cheaper", "cheapest", "higher", "rated", "rating", "more", "expensive",
            "another", "options", "please", "out", "from", "among", "in", "it", "this"
          ].includes(t)
      ).length === 0;
  const isReferencingHistoryProducts =
    explicitlyReferencesPrevious ||
    ((intentInfo.intent === "PRODUCT_COMPARISON" || intentInfo.intent === "RECOMMENDATION_EXPLANATION") &&
      queryHasNoNewProductTerms);

  if (!isPureActionOrPolicy && !isOrderTrackingOnly && !skipCatalogSearch) {
    try {
      // If user is asking about previously shown products ("out of these", "best one", "compare them"),
      // pull the exact product list from conversationHistory first.
      if (isReferencingHistoryProducts && Array.isArray(conversationHistory) && conversationHistory.length > 0) {
        let historyProducts = [];
        for (let i = conversationHistory.length - 1; i >= 0; i--) {
          const msg = conversationHistory[i];
          if (msg && Array.isArray(msg.products) && msg.products.length > 0) {
            historyProducts = msg.products;
            break;
          }
        }

        if (historyProducts.length > 0) {
          if (isDbReady()) {
            const ids = historyProducts.map((p) => p._id).filter(Boolean);
            const freshProducts = await ProductModel.find({
              _id: { $in: ids },
              status: true,
              stock: { $gt: 0 },
              isDraft: { $ne: true }
            })
              .populate("category_id", "name")
              .populate("brand_id", "name");

            if (freshProducts.length > 0) {
              retrievedProducts = freshProducts;
            } else {
              retrievedProducts = historyProducts.filter((p) => p && p.status !== false && Number(p.stock) > 0);
            }
          } else {
            retrievedProducts = historyProducts.filter((p) => p && p.status !== false && Number(p.stock) > 0);
          }

          // Rank highest-rated first, then best value (lowest price) & highest stock
          retrievedProducts.sort((a, b) => {
            const rDiff = (Number(b.rating) || 0) - (Number(a.rating) || 0);
            if (rDiff !== 0) return rDiff;
            const pDiff = (Number(a.price) || 0) - (Number(b.price) || 0);
            if (pDiff !== 0) return pDiff;
            return (Number(b.stock) || 0) - (Number(a.stock) || 0);
          });
        }
      }

      if (retrievedProducts.length === 0) {
        const isCheaper = trimmedQuery.toLowerCase().includes("cheap") || intentInfo.intent === "PRODUCT_SEARCH_FOLLOWUP";
        const isBestRated = trimmedQuery.toLowerCase().includes("best") || trimmedQuery.toLowerCase().includes("rating");

        retrievedProducts = await retrieveVerifiedProducts(trimmedQuery, {
          currentProductId,
          contextualCategory: multiTurnContext.contextualCategory,
          isCheaperRequest: isCheaper,
          isBestRatedRequest: isBestRated,
          limit: 6
        });
      }
    } catch (prodErr) {
      console.error("Product retrieval error:", prodErr);
    }
  }

  // Step 6: Gather Genuine Recommendation Reasons
  const productReasons = [];
  for (const prod of retrievedProducts) {
    const pPrice = Number(prod.price) || 0;
    const reasons = [];

    if (prod.category_id?.name) {
      reasons.push(`Category: ${prod.category_id.name}`);
    }
    reasons.push(`Verified Price: ₹${pPrice.toLocaleString()}`);
    if (Number(prod.rating) >= 4) {
      reasons.push(`Top Rated: ${Number(prod.rating).toFixed(1)}★ customer rating`);
    }
    reasons.push(`Ready to Ship: ${prod.stock} units in stock`);

    productReasons.push({
      productId: prod._id,
      name: prod.name,
      reasons
    });
  }

  // Step 6b: Resolve Target Product for Direct Add To Cart or Order Tasks
  let targetProduct = null;
  let actionTask = null;

  if (intentInfo.intent === "EXECUTE_ADD_TO_CART" || intentInfo.intent === "EXECUTE_ORDER") {
    // 1. Check if user is currently viewing a product detail page
    if (currentProductObj) {
      targetProduct = currentProductObj;
    }

    // 2. Search by product name extracted from user message
    if (!targetProduct) {
      const cleanSearch = trimmedQuery
        .replace(/add\s+to\s+cart|add\s+this\s+to\s+cart|add\s+it\s+to\s+cart|add\s+into\s+cart|put\s+in\s+cart/gi, "")
        .replace(/order\s+this|buy\s+now|buy\s+this|place\s+order\s+for|order|buy/gi, "")
        .replace(/please|can\s+you|for\s+me|my\s+cart|to\s+cart|in\s+cart/gi, "")
        .trim();

      if (cleanSearch.length > 1) {
        try {
          const candidates = await retrieveVerifiedProducts(cleanSearch, { limit: 1 });
          if (candidates.length > 0) {
            targetProduct = candidates[0];
          }
        } catch (e) {}
      }
    }

    // 3. Fallback to candidate list or conversation history
    if (!targetProduct && retrievedProducts.length > 0) {
      targetProduct = retrievedProducts[0];
    } else if (!targetProduct && Array.isArray(conversationHistory) && conversationHistory.length > 0) {
      for (let i = conversationHistory.length - 1; i >= 0; i--) {
        const msg = conversationHistory[i];
        if (msg.products && Array.isArray(msg.products) && msg.products.length > 0) {
          targetProduct = msg.products[0];
          break;
        }
      }
    }

    // 4. Construct Action Task
    if (targetProduct) {
      actionTask = {
        type: intentInfo.intent === "EXECUTE_ORDER" ? "ORDER_NOW" : "ADD_TO_CART",
        product: {
          _id: targetProduct._id,
          name: targetProduct.name,
          price: targetProduct.price,
          image: targetProduct.image,
          category_id: targetProduct.category_id,
          stock: targetProduct.stock
        },
        target: intentInfo.intent === "EXECUTE_ORDER" ? "/checkout" : "/cart"
      };

      if (!retrievedProducts.some(p => p._id.toString() === targetProduct._id.toString())) {
        retrievedProducts.unshift(targetProduct);
      }
    }
  }

  // Step 7: Determine Contextual Action Buttons
  const actions = [];
  if (actionTask) {
    if (actionTask.type === "ORDER_NOW") {
      actions.push(
        { label: "💳 Proceed to Checkout", action: "NAVIGATE", target: "/checkout", primary: true },
        { label: "🛒 View Cart", action: "NAVIGATE", target: "/cart", primary: false }
      );
    } else {
      actions.push(
        { label: "🛒 Open Cart", action: "NAVIGATE", target: "/cart", primary: true },
        { label: "💳 Checkout", action: "NAVIGATE", target: "/checkout", primary: false }
      );
    }
  } else if (intentInfo.intent === "EXECUTE_ADD_TO_CART" || intentInfo.intent === "EXECUTE_ORDER") {
    actions.push(
      { label: "🛍️ Browse Products", action: "NAVIGATE", target: "/CardProduct", primary: true },
      { label: "📂 View Categories", action: "NAVIGATE", target: "/CardCategory", primary: false }
    );
  } else if (intentInfo.intent === "ACTION_NAVIGATION" && retrievedDocs.length > 0 && retrievedDocs[0].actions) {
    actions.push(...retrievedDocs[0].actions);
  } else if (intentInfo.intent === "CART_INSIGHTS") {
    actions.push(
      { label: "🛒 Open Cart", action: "NAVIGATE", target: "/cart", primary: true },
      { label: "💳 Checkout", action: "NAVIGATE", target: "/checkout", primary: false }
    );
  } else if (intentInfo.intent === "DEALS_COUPONS") {
    actions.push(
      { label: "🏷️ Open Cart & Apply Code", action: "NAVIGATE", target: "/cart", primary: true },
      { label: "🛍️ View Deals", action: "NAVIGATE", target: "/CardProduct", primary: false }
    );
  } else if (intentInfo.intent === "ORDER_TRACKING") {
    actions.push(
      { label: "📦 View My Orders", action: "NAVIGATE", target: "/myorders", primary: true }
    );
  } else if (retrievedDocs.length > 0 && retrievedDocs[0].actions) {
    actions.push(...retrievedDocs[0].actions);
  }

  // Fallback explore action if no products found
  if (intentInfo.intent === "PRODUCT_SEARCH" && retrievedProducts.length === 0) {
    actions.push(
      { label: "🛍️ View Catalog", action: "NAVIGATE", target: "/CardProduct", primary: true },
      { label: "📂 Browse Categories", action: "NAVIGATE", target: "/CardCategory", primary: false }
    );
  }

  // Step 8: Build Augmented Grounded Prompt & Generate via Gemini API
  const prompt = buildShoppingPrompt({
    query: trimmedQuery,
    customerName,
    intentInfo,
    retrievedDocs,
    retrievedProducts,
    userProfile,
    cartDetails,
    activeCoupons,
    latestOrder,
    currentProductObj,
    storeCategories,
    customerAccount,
    resolvedTimeInfo
  });

  let generatedMessage = "";
  const ai = getAiClient();

  if (ai && !actionTask && intentInfo.intent !== "EXECUTE_ADD_TO_CART" && intentInfo.intent !== "EXECUTE_ORDER") {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: prompt
        });
        generatedMessage = response.text ? response.text.trim() : "";
        if (generatedMessage) break;
      } catch (genErr) {
        const isTransient = /503|429|UNAVAILABLE|overloaded|high demand/i.test(genErr.message || "");
        if (attempt === 1 && isTransient) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        console.warn("Gemini generation failed, falling back to deterministic RAG synthesis:", genErr.message);
        break;
      }
    }
  }

  if (actionTask) {
    if (actionTask.type === "ORDER_NOW") {
      generatedMessage = `I'm preparing your order for **${actionTask.product.name}** (₹${actionTask.product.price}) and taking you to checkout to place your order!`;
    } else {
      generatedMessage = `I'm adding **${actionTask.product.name}** (₹${actionTask.product.price}) to your shopping cart right away!`;
    }
  } else if (intentInfo.intent === "EXECUTE_ADD_TO_CART" || intentInfo.intent === "EXECUTE_ORDER") {
    generatedMessage = `Which product would you like me to add to your cart or order? Please specify the product name (for example, "Add Philips bulb to cart")!`;
  } else if (!generatedMessage) {
    generatedMessage = generateFallbackResponse({
      customerName,
      intentInfo,
      retrievedDocs,
      retrievedProducts,
      cartDetails,
      activeCoupons,
      latestOrder,
      customerAccount,
      resolvedTimeInfo
    });
  }

  // Step 9: Grounding Sources
  const sources = [];
  if (retrievedDocs.length > 0) {
    sources.push(...retrievedDocs.map(d => `Store Knowledge: ${d.title}`));
  }
  if (retrievedProducts.length > 0) {
    sources.push(`Live Catalog (${retrievedProducts.length} verified in-stock items)`);
  }
  if (cartDetails.count > 0) {
    sources.push(`Active Cart Context (${cartDetails.count} items)`);
  }
  if (activeCoupons.length > 0) {
    sources.push(`Verified Store Coupons (${activeCoupons.length} active)`);
  }
  if (sources.length === 0) {
    sources.push("Aventra Personal Shopping Assistant");
  }

  let responseType = "rag_response";
  if (actionTask) responseType = "action_execution";
  else if (intentInfo.intent === "ACTION_NAVIGATION") responseType = "action_navigation";
  else if (intentInfo.intent === "CART_INSIGHTS") responseType = "cart_insights";
  else if (intentInfo.intent === "DEALS_COUPONS") responseType = "deals_coupons";
  else if (intentInfo.intent === "ORDER_TRACKING") responseType = "order_tracking";
  else if (intentInfo.intent === "STORE_POLICY_FAQ") responseType = "store_policy_faq";
  else if (intentInfo.intent === "ORGANIZATION_INFO") responseType = "organization_info";
  else if (intentInfo.intent === "DATE_TIME_INFO") responseType = "date_time_info";
  else if (intentInfo.intent === "CUSTOMER_SELF_INFO") responseType = "customer_self_info";
  else if (intentInfo.intent === "OFF_TOPIC") responseType = "off_topic";
  else if (retrievedProducts.length > 0) responseType = "product_recommendation";
  else if (intentInfo.intent === "PRODUCT_COMPARISON") responseType = "product_comparison";
  else responseType = "general_answer";

  return {
    success: true,
    status: 200,
    type: responseType,
    intent: intentInfo.intent,
    actionTask: actionTask,
    message: generatedMessage,
    products: retrievedProducts,
    reasons: productReasons,
    actions: actions,
    grounding: {
      sources: sources,
      retrievedDocsCount: retrievedDocs.length,
      retrievedProductsCount: retrievedProducts.length,
      cartSubtotal: cartDetails.total,
      freeShippingQualified: cartDetails.total >= 499
    }
  };
}

module.exports = {
  executeRagQuery,
  analyzeQueryIntent,
  retrieveStoreKnowledge,
  retrieveVerifiedProducts,
  KNOWLEDGE_BASE
};
