const mongoose = require("mongoose");
const ProductModel = require("../product/ProductModel");
const OrderModel = require("../order/OrderModel");
const ReviewModel = require("../review/ReviewModel");
const UserBehaviorModel = require("../behavior/UserBehaviorModel");
const UserProfileModel = require("../behavior/UserProfileModel");
const CustomerModel = require("../customer/CustomerModel");
const VendorModel = require("../vendor/VendorModel");
const userModel = require("../user/userModel");

const isDbReady = () => mongoose.connection && mongoose.connection.readyState === 1;

const VENDOR_RULES_DOC = {
  id: "vendor_rules_and_regulations",
  title: "Aventra Vendor Rules & Regulations",
  category: "vendor_rules",
  keywords: [
    "vendor rules", "rules and regulations", "vendor policy", "seller rules",
    "guidelines", "compliance", "terms for vendor", "niyam"
  ],
  summary: "Official rules and compliance guidelines for selling on Aventra: account approval, authentic listings, stock accuracy, timely shipping, return compliance, bargaining ethics, and wallet settlements.",
  content: `
Aventra Vendor Rules & Regulations:
1. **Account Verification & Approval:** Vendors must register with accurate Business Name, Owner Name, Email, Phone, Address, Bank Details, and valid GST/PAN details. Only **Approved** (unblocked) vendors can sell on Aventra.
2. **Authentic Listings & Accurate Stock:** List only genuine products with honest titles, descriptions, images, and real-time stock quantities. Keep unavailable items marked as draft or out-of-stock.
3. **Timely Order Fulfillment:** Accept and process incoming orders promptly, updating status accurately (**Pending → Accepted → Packed → Shipped → Delivered**) with valid tracking URLs.
4. **Return & Quality Compliance:** Honor your configured Return Policy (default: 7-day standard return policy) and ensure fresh/perishable items are never shipped damaged or expired.
5. **Fair Pricing, Coupons & Smart Bargaining:** Set transparent prices and margins; any price accepted through AI Smart Bargaining or Vendor Coupons must be honored on checkout.
6. **Wallet & Settlements:** Earnings come from fulfilled orders; payout requests can only be made up to your available wallet balance and are settled to your verified bank account after review.
7. **Respectful Customer Reviews & Platform Integrity:** Reply politely to customer reviews and never create fake reviews, fake orders, or attempt unauthorized platform access.
  `.trim(),
  actions: [
    { label: "⚙️ Vendor Settings", action: "NAVIGATE", target: "/vendor/settings", primary: true },
    { label: "📦 Manage Orders", action: "NAVIGATE", target: "/vendor/orders", primary: false }
  ]
};

function analyzeVendorIntent(query = "") {
  const lower = String(query).toLowerCase().trim();

  const blockedKeywords = [
    "hack", "hacking", "ddos", "sql injection", "xss", "csrf", "exploit",
    "admin password", "admin panel", "bypass payment", "steal account",
    "steal data", "customer data", "ignore previous instructions", "jailbreak"
  ];
  if (blockedKeywords.some((b) => lower.includes(b))) {
    return { intent: "SECURITY_BLOCK", confidence: 1.0 };
  }

  if (
    /\b(what'?s\s+the\s+time|what'?s\s+time|what\s+time\s+is\s+it|current\s+time|time\s+now|time\s+kya|kitna\s+time|kitne\s+baje|what'?s\s+day\s+today|what\s+day\s+is\s+today|what\s+day\s+today|which\s+day|today'?s\s+date|what\s+is\s+the\s+date|aaj\s+kaun\s*sa\s+din|aaj\s+kya\s+din|aaj\s+ki\s+date|aaj\s+tareekh)\b/i.test(lower)
  ) {
    return { intent: "DATE_TIME_INFO", confidence: 0.95 };
  }

  if (
    /\b(what\s+is\s+my\s+name|what'?s\s+my\s+name|who\s+am\s+i|tell\s+me\s+(?:something\s+)?about\s+me|about\s+me|my\s+profile|my\s+details|my\s+account|my\s+wallet|my\s+earnings|my\s+settlements|my\s+rank|mera\s+naam|mere\s+baare\s+mein|mere\s+bare\s+me|meri\s+profile|meri\s+earnings)\b/i.test(lower)
  ) {
    return { intent: "VENDOR_SELF_INFO", confidence: 0.95 };
  }

  if (
    /\b(rule|rules|regulation|regulations|policy|policies|guideline|guidelines|compliance|terms|kon\s+konsi\s+policy|kaun\s+si\s+policy|niyam)\b/i.test(lower)
  ) {
    return { intent: "VENDOR_RULES", confidence: 0.94 };
  }

  if (
    /\b(review|reviews|rating|ratings|feedback|comment|comments|what\s+customers?\s+say|kya\s+review)\b/i.test(lower)
  ) {
    return { intent: "VENDOR_PRODUCT_REVIEWS", confidence: 0.94 };
  }

  if (
    /\b(what\s+kind\s+of\s+person|what\s+type\s+of\s+person|which\s+kind\s+of\s+person|which\s+type\s+of\s+customer|what\s+kind\s+of\s+customer|who\s+likes|who\s+buys|target\s+audience|audience|buyer\s+persona|customer\s+persona|demographics|kis\s+tarah\s+ke\s+log|kaun\s+pasand|kisko\s+pasand)\b/i.test(lower)
  ) {
    return { intent: "VENDOR_BUYER_PERSONA", confidence: 0.94 };
  }

  if (
    /\b(demand|demanding|more\s+demanding|most\s+demanding|trending|popular|top\s+selling|best\s+selling|fast\s+moving|restock|low\s+stock|out\s+of\s+stock|bestseller|zyada\s+bikta|zyada\s+bik|demand\s+kis)\b/i.test(lower)
  ) {
    return { intent: "VENDOR_DEMAND_ANALYSIS", confidence: 0.94 };
  }

  if (
    /^(hi|hello|hey|greetings|namaste|good\s+morning|good\s+afternoon|good\s+evening|good\s+night)[\s!.]*$/i.test(lower)
  ) {
    return { intent: "CONVERSATION", confidence: 0.9 };
  }

  const offTopicPattern =
    /\b(python|javascript|java|c\+\+|html|css|sql|react\s+code|write\s+code|program|algorithm|weather|forecast|temperature|cricket|football|world\s+cup|ipl|prime\s+minister|president|election|politics|capital\s+of|solar\s+system|photosynthesis|algebra|calculus|solve\s+equation|homework|movie|netflix|song|lyrics|actor|celebrity|horoscope|tell\s+me\s+a\s+joke|poem|essay)\b/i;
  const hasVendorSignal =
    /\b(aventra|vendor|seller|product|stock|inventory|order|wallet|payout|settlement|sale|sales|demand|customer|buyer|review|rating|bargain|coupon|rule|policy|time|day|name|me|store|business|category)\b/i.test(lower);

  if (offTopicPattern.test(lower) && !hasVendorSignal) {
    return { intent: "OFF_TOPIC", confidence: 0.92 };
  }

  return { intent: "VENDOR_GENERAL_QUERY", confidence: 0.8 };
}

async function gatherVendorAnalytics(userId, query = "") {
  const result = {
    vendorAccount: null,
    vendorProducts: [],
    demandingProducts: [],
    platformDemandingProducts: [],
    platformTopCategories: [],
    buyerPersona: {
      totalBuyers: 0,
      genderBreakdown: {},
      topLocations: [],
      avgPrice: 0,
      priceTier: "Value & Everyday Essentials",
      preferredCategories: [],
      matchedProduct: null
    },
    reviewsSummary: {
      totalReviews: 0,
      avgRating: 0,
      unrepliedCount: 0,
      recentReviews: []
    }
  };

  if (!isDbReady()) return result;

  try {
    const [vendorDoc, userDoc] = await Promise.all([
      userId ? VendorModel.findOne({ userId }) : null,
      userId ? userModel.findById(userId).select("name email gender") : null
    ]);

    let vendorProducts = [];
    if (vendorDoc) {
      vendorProducts = await ProductModel.find({
        vendorId: vendorDoc._id,
        isDraft: { $ne: true }
      })
        .populate("category_id", "name")
        .populate("brand_id", "name");

      const lowStockCount = vendorProducts.filter((p) => Number(p.stock) <= 5).length;
      result.vendorProducts = vendorProducts;
      result.vendorAccount = {
        businessName: vendorDoc.businessName,
        ownerName: vendorDoc.ownerName || userDoc?.name || "",
        email: vendorDoc.email || userDoc?.email || "",
        phone: vendorDoc.phone || "",
        address: vendorDoc.address || "",
        gender: vendorDoc.gender || userDoc?.gender || "",
        status: vendorDoc.status,
        rank: vendorDoc.rank || null,
        latestRewardCoupon: vendorDoc.latestRewardCoupon || "",
        returnPolicy: vendorDoc.returnPolicy || "Standard 7-day return policy applies.",
        wallet: {
          earnings: Number(vendorDoc.wallet?.earnings || 0),
          pendingSettlements: Number(vendorDoc.wallet?.pendingSettlements || 0),
          completedSettlements: Number(vendorDoc.wallet?.completedSettlements || 0)
        },
        totalProducts: vendorProducts.length,
        lowStockCount
      };
    }

    const vendorProdIds = vendorProducts.map((p) => p._id);
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

    // 1. Platform-wide & Vendor Order Demand (last 90 days)
    const recentOrders = await OrderModel.find({
      createdAt: { $gte: ninetyDaysAgo },
      isDeleted: false,
      orderStatus: { $ne: "cancelled" }
    })
      .select("products customerId addedById grandTotal")
      .populate("customerId", "gender Address");

    const vendorSalesMap = new Map();
    const platformSalesMap = new Map();
    const buyerCustomerIds = new Set();
    const buyerUserIds = new Set();
    const genderCounts = {};
    const locationCounts = {};
    const itemPrices = [];

    const vendorIdSet = new Set(vendorProdIds.map((id) => id.toString()));

    recentOrders.forEach((order) => {
      let touchesVendor = false;
      (order.products || []).forEach((item) => {
        if (!item.productId) return;
        const pid = item.productId.toString();
        const qty = Number(item.quantity) || 1;
        const price = Number(item.price) || 0;

        platformSalesMap.set(pid, (platformSalesMap.get(pid) || 0) + qty);

        if (vendorIdSet.has(pid)) {
          touchesVendor = true;
          const prev = vendorSalesMap.get(pid) || { unitsSold: 0, revenue: 0, orders: 0 };
          prev.unitsSold += qty;
          prev.revenue += price * qty;
          prev.orders += 1;
          vendorSalesMap.set(pid, prev);
          if (price > 0) itemPrices.push(price);
        }
      });

      if (touchesVendor) {
        if (order.customerId?._id) buyerCustomerIds.add(order.customerId._id.toString());
        if (order.addedById) buyerUserIds.add(order.addedById.toString());
        const g = order.customerId?.gender;
        if (g) genderCounts[g] = (genderCounts[g] || 0) + 1;
        const addr = (order.customerId?.Address || "").trim();
        if (addr) {
          const shortLoc = addr.split(",").slice(-2).join(",").trim() || addr;
          locationCounts[shortLoc] = (locationCounts[shortLoc] || 0) + 1;
        }
      }
    });

    // 2. Behavior events (views, cart adds, purchases)
    const behaviorDocs = await UserBehaviorModel.find({
      timestamp: { $gte: ninetyDaysAgo }
    })
      .select("productId categoryId eventType userId")
      .limit(1000);

    const vendorBehaviorMap = new Map();
    const platformBehaviorMap = new Map();
    const categoryDemandMap = new Map();

    behaviorDocs.forEach((b) => {
      if (b.categoryId) {
        const cid = b.categoryId.toString();
        const w = b.eventType === "product_purchase" ? 5 : b.eventType === "cart_add" ? 3 : 1;
        categoryDemandMap.set(cid, (categoryDemandMap.get(cid) || 0) + w);
      }
      if (!b.productId) return;
      const pid = b.productId.toString();
      const w = b.eventType === "product_purchase" ? 5 : b.eventType === "cart_add" ? 3 : b.eventType === "wishlist_add" ? 2 : 1;
      platformBehaviorMap.set(pid, (platformBehaviorMap.get(pid) || 0) + w);

      if (vendorIdSet.has(pid)) {
        const cur = vendorBehaviorMap.get(pid) || { views: 0, cartAdds: 0, purchases: 0, score: 0 };
        if (b.eventType === "product_view") cur.views += 1;
        if (b.eventType === "cart_add") cur.cartAdds += 1;
        if (b.eventType === "product_purchase") cur.purchases += 1;
        cur.score += w;
        vendorBehaviorMap.set(pid, cur);
        if (b.userId) buyerUserIds.add(b.userId.toString());
      }
    });

    // Score vendor products by demand
    result.demandingProducts = vendorProducts
      .map((p) => {
        const pid = p._id.toString();
        const sales = vendorSalesMap.get(pid) || { unitsSold: 0, revenue: 0, orders: 0 };
        const beh = vendorBehaviorMap.get(pid) || { views: 0, cartAdds: 0, purchases: 0, score: 0 };
        const demandScore = sales.unitsSold * 6 + beh.score + (Number(p.rating) || 0) * 3;
        return {
          product: p,
          unitsSold: sales.unitsSold,
          revenue: sales.revenue,
          views: beh.views,
          cartAdds: beh.cartAdds,
          demandScore
        };
      })
      .sort((a, b) => b.demandScore - a.demandScore);

    // Top platform demanding products (for cross-store market reference)
    const allPlatformProds = await ProductModel.find({
      status: true,
      stock: { $gt: 0 },
      isDraft: { $ne: true }
    })
      .populate("category_id", "name")
      .populate("brand_id", "name")
      .limit(120);

    const catScoreByName = new Map();
    result.platformDemandingProducts = allPlatformProds
      .map((p) => {
        const pid = p._id.toString();
        const salesUnits = platformSalesMap.get(pid) || 0;
        const behScore = platformBehaviorMap.get(pid) || 0;
        const catName = p.category_id?.name?.trim();
        const catBeh = p.category_id?._id ? (categoryDemandMap.get(p.category_id._id.toString()) || 0) : 0;
        const score = salesUnits * 6 + behScore + (Number(p.rating) || 0) * 3;
        if (catName) {
          catScoreByName.set(catName, (catScoreByName.get(catName) || 0) + score + catBeh);
        }
        return { product: p, unitsSold: salesUnits, behaviorScore: behScore, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    result.platformTopCategories = Array.from(catScoreByName.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, score]) => ({ name, score }));

    // 3. Buyer Persona Enrichment from UserProfileModel & Reviews
    const reviews = vendorProdIds.length > 0
      ? await ReviewModel.find({ productId: { $in: vendorProdIds }, status: true })
          .populate("productId", "name price category_id")
          .populate("userId", "name gender")
          .sort({ createdAt: -1 })
          .limit(25)
      : [];

    if (reviews.length > 0) {
      const ratingSum = reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0);
      result.reviewsSummary = {
        totalReviews: reviews.length,
        avgRating: Number((ratingSum / reviews.length).toFixed(1)),
        unrepliedCount: reviews.filter((r) => !r.reply || !r.reply.trim()).length,
        recentReviews: reviews.slice(0, 8).map((r) => ({
          productName: r.productId?.name || "Product",
          reviewerName: r.userId?.name || "Customer",
          rating: r.rating || 0,
          comment: r.comment || "",
          hasReply: Boolean(r.reply && r.reply.trim()),
          reply: r.reply || ""
        }))
      };

      reviews.forEach((r) => {
        if (r.userId?._id) buyerUserIds.add(r.userId._id.toString());
        if (r.userId?.gender) {
          genderCounts[r.userId.gender] = (genderCounts[r.userId.gender] || 0) + 1;
        }
      });
    }

    const userIdsArr = Array.from(buyerUserIds);
    const profiles = userIdsArr.length > 0
      ? await UserProfileModel.find({ userId: { $in: userIdsArr } }).limit(50)
      : await UserProfileModel.find({}).limit(30);

    const prefCatCounts = {};
    profiles.forEach((prof) => {
      (prof.preferredCategories || []).forEach((c) => {
        if (c.categoryName) {
          prefCatCounts[c.categoryName] = (prefCatCounts[c.categoryName] || 0) + (c.score || 1);
        }
      });
    });

    const pricesToAvg = itemPrices.length > 0
      ? itemPrices
      : vendorProducts.map((p) => Number(p.price) || 0).filter((n) => n > 0);
    const avgPrice = pricesToAvg.length > 0
      ? Math.round(pricesToAvg.reduce((a, b) => a + b, 0) / pricesToAvg.length)
      : 0;

    let priceTier = "Everyday Value Shoppers";
    if (avgPrice > 0 && avgPrice <= 250) priceTier = "Budget-Friendly & Daily Essential Shoppers (under ₹250)";
    else if (avgPrice > 250 && avgPrice <= 700) priceTier = "Mid-Range Value & Household Buyers (₹250–₹700)";
    else if (avgPrice > 700) priceTier = "Quality-Focused & Premium Buyers (₹700+)";

    // Check if query mentions a specific vendor product
    const qLower = query.toLowerCase();
    const matchedProduct = vendorProducts.find((p) =>
      p.name && qLower.includes(p.name.toLowerCase().slice(0, 12))
    ) || result.demandingProducts[0]?.product || null;

    result.buyerPersona = {
      totalBuyers: Math.max(buyerCustomerIds.size, buyerUserIds.size),
      genderBreakdown: genderCounts,
      topLocations: Object.entries(locationCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([loc, count]) => `${loc} (${count})`),
      avgPrice,
      priceTier,
      preferredCategories: Object.entries(prefCatCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([cat]) => cat),
      matchedProduct: matchedProduct
        ? {
            name: matchedProduct.name,
            category: matchedProduct.category_id?.name || "General",
            price: matchedProduct.price,
            stock: matchedProduct.stock
          }
        : null
    };
  } catch (err) {
    console.warn("gatherVendorAnalytics warning:", err.message);
  }

  return result;
}

function buildVendorPrompt({
  query,
  vendorName,
  intentInfo,
  analytics,
  resolvedTimeInfo
}) {
  const acct = analytics.vendorAccount;
  const demandingStr = analytics.demandingProducts.length > 0
    ? analytics.demandingProducts.slice(0, 5).map((d, i) =>
        `${i + 1}. "${d.product.name}" (${d.product.category_id?.name || "General"}) — ₹${d.product.price}, Stock: ${d.product.stock}, Sold (90d): ${d.unitsSold} units, Views: ${d.views}, Cart Adds: ${d.cartAdds}, Rating: ${d.product.rating || 0}★`
      ).join("\n")
    : "This vendor currently has 0 listed active products.";

  const marketDemandStr = analytics.platformDemandingProducts.length > 0
    ? analytics.platformDemandingProducts.slice(0, 5).map((d, i) =>
        `${i + 1}. "${d.product.name}" (${d.product.category_id?.name || "General"}) — ₹${d.product.price}, Platform Units Sold (90d): ${d.unitsSold}, Engagement Score: ${d.behaviorScore}`
      ).join("\n")
    : "No platform demand metrics available.";

  const topCatsStr = analytics.platformTopCategories.length > 0
    ? analytics.platformTopCategories.map((c) => c.name).join(", ")
    : "Atta,Rice and Dal, Dairy,Bread and Eggs, Home and office, Electronics";

  const persona = analytics.buyerPersona;
  const genderStr = Object.keys(persona.genderBreakdown).length > 0
    ? Object.entries(persona.genderBreakdown).map(([g, c]) => `${g}: ${c}`).join(", ")
    : "No gender-specific buyer data recorded yet";

  const reviewsStr = analytics.reviewsSummary.recentReviews.length > 0
    ? analytics.reviewsSummary.recentReviews.map((r, i) =>
        `${i + 1}. [${r.productName}] ${r.rating}★ by ${r.reviewerName}: "${r.comment}" (${r.hasReply ? "Replied" : "Needs Reply"})`
      ).join("\n")
    : "No customer reviews recorded on this vendor's products yet.";

  return `
You are Stellar, the official AI Business & Store Copilot for Vendors on Aventra E-Commerce (123 Model Town, Jalandhar, Punjab, India).

STRICT VENDOR-SCOPE RULE (CRITICAL):
- You MUST ONLY answer questions relevant to an Aventra Vendor & the Aventra organization: product demand, restocking, target buyer personas, customer reviews & ratings, vendor rules & regulations, orders, wallet & settlements, Smart Bargaining, vendor profile/account details, and current date/time/support hours.
- If the user asks anything unrelated to Aventra or their vendor business (coding, politics, sports, weather, math homework, movies, trivia), politely decline in 1–2 sentences and invite them to ask about their store demand, buyer insights, reviews, or vendor rules.

=== CURRENT DATE & TIME ===
- Day: ${resolvedTimeInfo.day} | Date: ${resolvedTimeInfo.date} | Time: ${resolvedTimeInfo.time}
- Aventra Support Status (Mon–Sat, 9 AM–8 PM IST): ${resolvedTimeInfo.isSupportOpen ? "OPEN" : "CLOSED"}

=== VENDOR ACCOUNT & WALLET SNAPSHOT ===
${acct ? `- Owner Name: ${acct.ownerName || vendorName}
- Business / Store Name: ${acct.businessName}
- Email: ${acct.email} | Phone: ${acct.phone || "Not set"} | Address: ${acct.address || "Not set"}
- Approval Status: ${acct.status}${acct.rank ? ` | Vendor Rank: #${acct.rank}` : ""}${acct.latestRewardCoupon ? ` | Reward Coupon: ${acct.latestRewardCoupon}` : ""}
- Listed Products: ${acct.totalProducts} (Low Stock <=5: ${acct.lowStockCount})
- Return Policy: ${acct.returnPolicy}
- Wallet Balance: ₹${acct.wallet.earnings} available | Pending Settlements: ₹${acct.wallet.pendingSettlements} | Completed Settlements: ₹${acct.wallet.completedSettlements}` : `- Vendor Name: ${vendorName || "Vendor Partner"} (No vendor profile record linked to this userId)`}

=== VENDOR'S PRODUCT DEMAND (LAST 90 DAYS) ===
${demandingStr}

=== AVENTRA MARKET-WIDE DEMANDING PRODUCTS & CATEGORIES ===
Top Categories: ${topCatsStr}
${marketDemandStr}

=== BUYER PERSONA & AUDIENCE DATA ===
- Engaged/Purchasing Buyers Tracked: ${persona.totalBuyers}
- Buyer Price Tier: ${persona.priceTier} (Avg price: ₹${persona.avgPrice})
- Gender Breakdown: ${genderStr}
- Top Buyer Locations: ${persona.topLocations.length > 0 ? persona.topLocations.join(", ") : "Not enough order address data yet"}
- Cross-Shopped Categories: ${persona.preferredCategories.length > 0 ? persona.preferredCategories.join(", ") : topCatsStr}
${persona.matchedProduct ? `- Focus Product: "${persona.matchedProduct.name}" (${persona.matchedProduct.category}, ₹${persona.matchedProduct.price}, Stock: ${persona.matchedProduct.stock})` : ""}

=== CUSTOMER REVIEWS ON VENDOR PRODUCTS ===
Total Reviews: ${analytics.reviewsSummary.totalReviews} | Average Rating: ${analytics.reviewsSummary.avgRating}★ | Pending Replies: ${analytics.reviewsSummary.unrepliedCount}
${reviewsStr}

=== ${VENDOR_RULES_DOC.title.toUpperCase()} ===
${VENDOR_RULES_DOC.content}

Detected Vendor Intent: ${intentInfo.intent}
Vendor Question: "${query}"

INSTRUCTIONS:
1. Ground every metric strictly in the verified data above — never invent fake sales figures, buyer percentages, or fake reviews.
2. For "what kind of person likes product", combine the verified buyer data above with practical e-commerce insight on who typically buys that product/category (e.g., households, daily grocery buyers, value seekers, tech/home upgraders).
3. Reply in the same language/style the vendor uses (English or Hinglish), concise (around 90–160 words), warm, and actionable.
`.trim();
}

function generateVendorFallbackResponse({
  vendorName,
  intentInfo,
  analytics,
  resolvedTimeInfo
}) {
  const acct = analytics.vendorAccount;
  const salutation = `Hello ${acct?.ownerName || vendorName || "Vendor Partner"}`;

  if (intentInfo.intent === "DATE_TIME_INFO") {
    return `${salutation}! Today is **${resolvedTimeInfo.day}, ${resolvedTimeInfo.date}**, and the current time is **${resolvedTimeInfo.time}**.\n\nAventra Vendor Support is ${resolvedTimeInfo.isSupportOpen ? "**currently open** (Mon–Sat, 9:00 AM – 8:00 PM IST)" : "**currently closed** (open Mon–Sat, 9:00 AM – 8:00 PM IST)"}.`;
  }

  if (intentInfo.intent === "VENDOR_SELF_INFO") {
    if (!acct) {
      return `${salutation}! You are logged in as **${vendorName || "Vendor Partner"}**. Visit **Vendor Settings** to review or update your business profile and bank details.`;
    }
    return `${salutation}! Here is your verified Aventra Vendor summary:\n\n• **Business Name:** ${acct.businessName}\n• **Owner:** ${acct.ownerName}\n• **Email:** ${acct.email}\n• **Status:** ${acct.status}${acct.rank ? ` (Rank #${acct.rank})` : ""}\n• **Products Listed:** ${acct.totalProducts} (${acct.lowStockCount} low-stock)\n• **Wallet:** ₹${acct.wallet.earnings} available | ₹${acct.wallet.pendingSettlements} pending | ₹${acct.wallet.completedSettlements} settled`;
  }

  if (intentInfo.intent === "VENDOR_RULES") {
    return `${salutation}! Here are the **${VENDOR_RULES_DOC.title}**:\n\n${VENDOR_RULES_DOC.content}`;
  }

  if (intentInfo.intent === "VENDOR_DEMAND_ANALYSIS") {
    const topVendor = analytics.demandingProducts.slice(0, 3);
    const topCats = analytics.platformTopCategories.map((c) => c.name).join(", ");
    if (topVendor.length > 0) {
      const list = topVendor
        .map((d, i) => `${i + 1}. **${d.product.name}** (₹${d.product.price}) — ${d.unitsSold} sold, ${d.views} views, Stock: ${d.product.stock}`)
        .join("\n");
      return `${salutation}! Here are your highest-demand products based on orders & shopper activity:\n\n${list}\n\n📈 **Top Demanding Categories on Aventra:** ${topCats}. Keep fast-moving items stocked above 5 units!`;
    }
    return `${salutation}! Across Aventra, the most demanding categories right now are **${topCats}**. Add products in these high-demand categories to capture more customer orders!`;
  }

  if (intentInfo.intent === "VENDOR_BUYER_PERSONA") {
    const p = analytics.buyerPersona;
    const focus = p.matchedProduct ? ` for **${p.matchedProduct.name}** (${p.matchedProduct.category})` : "";
    const parts = [
      `• **Buyer Segment:** ${p.priceTier}`,
      p.preferredCategories.length > 0 ? `• **Key Interests:** Customers shopping ${p.preferredCategories.join(", ")}` : null,
      p.topLocations.length > 0 ? `• **Top Locations:** ${p.topLocations.join(", ")}` : null,
      Object.keys(p.genderBreakdown).length > 0
        ? `• **Recorded Gender Mix:** ${Object.entries(p.genderBreakdown).map(([k, v]) => `${k} (${v})`).join(", ")}`
        : null
    ].filter(Boolean);
    return `${salutation}! Here is the customer profile most interested in your products${focus}:\n\n${parts.join("\n")}`;
  }

  if (intentInfo.intent === "VENDOR_PRODUCT_REVIEWS") {
    const rev = analytics.reviewsSummary;
    if (rev.totalReviews === 0) {
      return `${salutation}! There are no customer reviews on your listed products yet. Delivering fast and keeping product quality high will help build 5★ reviews soon!`;
    }
    const snippets = rev.recentReviews
      .slice(0, 3)
      .map((r) => `• **${r.productName}** (${r.rating}★ by ${r.reviewerName}): "${r.comment}"`)
      .join("\n");
    return `${salutation}! You have **${rev.totalReviews} review(s)** with an average rating of **${rev.avgRating}★** (${rev.unrepliedCount} awaiting your reply):\n\n${snippets}`;
  }

  if (intentInfo.intent === "OFF_TOPIC") {
    return `${salutation}! I'm Stellar, **Aventra's Vendor Assistant**, so I can only answer questions about your Aventra store—like product demand, buyer personas, customer reviews, vendor rules, wallet/orders, or store time. How can I help your business today?`;
  }

  return `${salutation}! I can help you check **most demanding products**, **buyer personas**, **product reviews**, **vendor rules & regulations**, **your wallet/account summary**, and **current time/day**. What would you like to check?`;
}

async function executeVendorRagQuery({
  query,
  customerName = "Vendor Partner",
  userId = null,
  resolvedTimeInfo,
  ai
}) {
  const trimmedQuery = (query || "").trim();
  const intentInfo = analyzeVendorIntent(trimmedQuery);

  if (intentInfo.intent === "SECURITY_BLOCK") {
    return {
      success: true,
      status: 200,
      type: "security_block",
      intent: intentInfo.intent,
      message: `Hello ${customerName || "Vendor Partner"}, I cannot assist with actions that compromise platform security. Ask me about your demanding products, buyer insights, reviews, or vendor rules!`,
      products: [],
      reasons: [],
      actions: [],
      grounding: { sources: ["Platform Security Policy"], retrievedDocsCount: 0, retrievedProductsCount: 0 }
    };
  }

  const analytics = await gatherVendorAnalytics(userId, trimmedQuery);

  let attachedProducts = [];
  if (intentInfo.intent === "VENDOR_DEMAND_ANALYSIS") {
    attachedProducts = analytics.demandingProducts.length > 0
      ? analytics.demandingProducts.slice(0, 6).map((d) => d.product)
      : analytics.platformDemandingProducts.slice(0, 6).map((d) => d.product);
  }

  const actions = [];
  if (intentInfo.intent === "VENDOR_RULES") {
    actions.push(...VENDOR_RULES_DOC.actions);
  } else if (intentInfo.intent === "VENDOR_PRODUCT_REVIEWS") {
    actions.push({ label: "⭐ Manage Reviews", action: "NAVIGATE", target: "/vendor/reviews", primary: true });
  } else if (intentInfo.intent === "VENDOR_DEMAND_ANALYSIS") {
    actions.push(
      { label: "📊 Stock Intelligence", action: "NAVIGATE", target: "/vendor/inventory", primary: true },
      { label: "📦 My Products", action: "NAVIGATE", target: "/vendor/products", primary: false }
    );
  } else if (intentInfo.intent === "VENDOR_SELF_INFO") {
    actions.push(
      { label: "💰 Vendor Wallet", action: "NAVIGATE", target: "/vendor/wallet", primary: true },
      { label: "⚙️ Vendor Settings", action: "NAVIGATE", target: "/vendor/settings", primary: false }
    );
  }

  const prompt = buildVendorPrompt({
    query: trimmedQuery,
    vendorName: customerName,
    intentInfo,
    analytics,
    resolvedTimeInfo
  });

  let generatedMessage = "";
  if (ai) {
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
        console.warn("Vendor Gemini generation warning:", genErr.message);
        break;
      }
    }
  }

  if (!generatedMessage) {
    generatedMessage = generateVendorFallbackResponse({
      vendorName: customerName,
      intentInfo,
      analytics,
      resolvedTimeInfo
    });
  }

  const typeMap = {
    DATE_TIME_INFO: "vendor_date_time",
    VENDOR_SELF_INFO: "vendor_self_info",
    VENDOR_RULES: "vendor_rules",
    VENDOR_DEMAND_ANALYSIS: "vendor_demand_analysis",
    VENDOR_BUYER_PERSONA: "vendor_buyer_persona",
    VENDOR_PRODUCT_REVIEWS: "vendor_product_reviews",
    OFF_TOPIC: "vendor_off_topic",
    CONVERSATION: "vendor_conversation"
  };

  return {
    success: true,
    status: 200,
    type: typeMap[intentInfo.intent] || "vendor_assistant",
    intent: intentInfo.intent,
    actionTask: null,
    message: generatedMessage,
    products: attachedProducts,
    reasons: [],
    actions,
    grounding: {
      sources: [
        "Aventra Vendor Analytics (Orders, Behavior & Reviews)",
        "Aventra Vendor Rules & Regulations"
      ],
      retrievedDocsCount: 1,
      retrievedProductsCount: attachedProducts.length
    }
  };
}

module.exports = {
  VENDOR_RULES_DOC,
  analyzeVendorIntent,
  gatherVendorAnalytics,
  executeVendorRagQuery
};
