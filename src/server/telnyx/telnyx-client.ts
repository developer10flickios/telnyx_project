import "server-only";
import { getTelnyxApiKey } from "@/config/env";

const TELNYX_BASE_URL = "https://api.telnyx.com/v2";

let detailRecordsChain: Promise<unknown> = Promise.resolve();
let lastDetailRecordAt = 0;

async function throttleDetailRecordsIfNeeded(path: string) {
  if (!path.includes("/detail_records")) return;
  const run = detailRecordsChain.then(async () => {
    const elapsed = Date.now() - lastDetailRecordAt;
    const minSpacingMs = 1100;
    if (elapsed < minSpacingMs) {
      await sleep(minSpacingMs - elapsed);
    }
    lastDetailRecordAt = Date.now();
  });
  detailRecordsChain = run.catch(() => {});
  await run;
}

export class TelnyxApiError extends Error {
  status: number;
  code?: string;
  raw?: unknown;

  constructor(message: string, status: number, code?: string, raw?: unknown) {
    super(message);
    this.name = "TelnyxApiError";
    this.status = status;
    this.code = code;
    this.raw = raw;
  }
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function telnyxRequest<T = any>(
  path: string,
  options?: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    params?: Record<string, string | number | boolean | string[] | undefined>;
    body?: unknown;
    timeoutMs?: number;
    maxRetries?: number;
  }
): Promise<T> {
  const apiKey = getTelnyxApiKey();
  const method = options?.method ?? "GET";
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const maxRetries =
    options?.maxRetries ?? (path.includes("/detail_records") ? 4 : 2);

  const url = new URL(
    path.startsWith("http") ? path : `${TELNYX_BASE_URL}${path}`
  );
  if (options?.params) {
    for (const [k, v] of Object.entries(options.params)) {
      if (v === undefined || v === null || v === "") continue;
      if (Array.isArray(v)) {
        for (const item of v) {
          url.searchParams.append(k, String(item));
        }
      } else {
        url.searchParams.set(k, String(v));
      }
    }
  }

  let attempt = 0;
  while (true) {
    await throttleDetailRecordsIfNeeded(path);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url.toString(), {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
          ...(options?.body !== undefined
            ? { "Content-Type": "application/json" }
            : {}),
        },
        body:
          options?.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
        cache: "no-store",
      });

      clearTimeout(timer);

      if (res.status === 429 && attempt < maxRetries) {
        attempt += 1;
        const retryAfter = Number(res.headers.get("retry-after"));
        const waitMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(4500, retryAfter * 1000)
            : 1300 * attempt + Math.floor(Math.random() * 300);
        await sleep(waitMs);
        continue;
      }

      const text = await res.text();
      let json: any = null;
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          json = { raw: text };
        }
      }

      if (!res.ok) {
        const err0 = json?.errors?.[0];
        const detail =
          err0?.detail ||
          err0?.title ||
          json?.detail ||
          json?.message ||
          `Telnyx API error (${res.status})`;
        throw new TelnyxApiError(
          String(detail),
          res.status,
          err0?.code ? String(err0.code) : undefined,
          json
        );
      }

      return json as T;
    } catch (err: any) {
      clearTimeout(timer);
      if (err instanceof TelnyxApiError) throw err;
      if (err?.name === "AbortError") {
        throw new TelnyxApiError(
          `Telnyx API request timed out (${path})`,
          504
        );
      }
      throw new TelnyxApiError(
        err?.message || "Failed to connect to Telnyx API",
        502
      );
    }
  }
}

export interface RawTelnyxPhone {
  id: string;
  phone_number: string;
  status: string | null;
  messaging_profile_id: string | null;
  messaging_profile_name: string | null;
  connection_id: string | null;
  connection_name: string | null;
  tags: string[];
  customer_reference: string | null;
  phone_number_type: string | null;
  purchased_at: string | null;
  created_at: string | null;
  monthly_cost: number | null;
}

export interface RawTelnyxVoiceSetting {
  id: string;
  phone_number: string | null;
  connection_id: string | null;
  customer_reference: string | null;
  call_forwarding_enabled: boolean;
  forwards_to: string | null;
  forwarding_type: string | null;
  cnam_listing_enabled: boolean;
  cnam_listing_details: string | null;
}

export interface RawTelnyxProfile {
  id: string;
  name: string;
  enabled: boolean;
  webhook_url: string | null;
  webhook_failover_url: string | null;
  whitelisted_destinations: string[];
  tcr_campaign_id: string | null;
  updated_at: string | null;
}

export interface RawTelnyxBrand {
  brandId: string;
  displayName: string;
  companyName: string | null;
  ein: string | null;
  status: string | null;
}

export interface RawTelnyxCampaign {
  campaignId: string;
  tcrCampaignId: string | null;
  brandId: string | null;
  usecase: string | null;
  description: string | null;
  status: string;
  tmobileStatus: string | null;
  attStatus: string | null;
  createDate: string | null;
  monthlyFee: number | null;
  billedDate: string | null;
  nextRenewalDate: string | null;
  autoRenewal: boolean;
}

export interface RawTelnyxMdr {
  uuid: string;
  direction: "inbound" | "outbound";
  cli: string | null;
  cld: string | null;
  created_at: string | null;
  sent_at: string | null;
  completed_at: string | null;
  delivery_status: string;
  carrier: string | null;
  cost: number;
  currency: string;
  parts: number;
  message_type: string | null;
  profile_id: string | null;
  errors: string | null;
}

export interface RawTelnyxCdr {
  id: string;
  record_type: string;
  direction: "inbound" | "outbound";
  cli: string | null;
  cld: string | null;
  cf_number?: string | null;
  started_at: string;
  answered_at: string | null;
  finished_at: string | null;
  duration_sec: number;
  billed_sec: number;
  status: string;
  cost: number;
  currency: string;
}

export const telnyxClient = {
  async getBalance(): Promise<{
    balance: number;
    currency: string;
    creditLimit: number;
    availableCredit: number;
    pending: number;
    frozen: number;
  } | null> {
    try {
      const res = await telnyxRequest<{ data?: Record<string, unknown> }>(
        "/balance",
        { timeoutMs: 10_000 }
      );
      const d = res?.data ?? {};
      return {
        balance: Number(d.balance ?? 0) || 0,
        currency: String(d.currency ?? "USD"),
        creditLimit: Number(d.credit_limit ?? 0) || 0,
        availableCredit: Number(d.available_credit ?? d.balance ?? 0) || 0,
        pending: Number(d.pending ?? 0) || 0,
        frozen: Number(d.frozen ?? 0) || 0,
      };
    } catch {
      return null;
    }
  },

  async listAllPhoneNumbers(): Promise<RawTelnyxPhone[]> {
    const out: RawTelnyxPhone[] = [];
    let page = 1;
    const pageSize = 100;

    while (page <= 50) {
      const res = await telnyxRequest<{ data?: any[] }>("/phone_numbers", {
        params: {
          "page[number]": page,
          "page[size]": pageSize,
        },
      });
      const rows = Array.isArray(res?.data) ? res.data : [];
      for (const r of rows) {
        if (!r?.phone_number) continue;
        const monthlyRaw = Number(
          r?.cost_information?.monthly_cost ?? r?.monthly_cost ?? NaN
        );
        out.push({
          id: String(r.id ?? ""),
          phone_number: String(r.phone_number),
          status: r.status != null ? String(r.status) : null,
          messaging_profile_id:
            r.messaging_profile_id && String(r.messaging_profile_id).trim()
              ? String(r.messaging_profile_id)
              : null,
          messaging_profile_name:
            r.messaging_profile_name != null
              ? String(r.messaging_profile_name)
              : null,
          connection_id:
            r.connection_id && String(r.connection_id).trim()
              ? String(r.connection_id)
              : null,
          connection_name:
            r.connection_name && String(r.connection_name).trim()
              ? String(r.connection_name)
              : null,
          tags: Array.isArray(r.tags)
            ? r.tags.map((t: unknown) => String(t ?? "").trim()).filter(Boolean)
            : [],
          customer_reference:
            r.customer_reference && String(r.customer_reference).trim()
              ? String(r.customer_reference).trim()
              : null,
          phone_number_type:
            r.phone_number_type != null ? String(r.phone_number_type) : null,
          purchased_at: r.purchased_at ? String(r.purchased_at) : null,
          created_at: r.created_at ? String(r.created_at) : null,
          monthly_cost: Number.isFinite(monthlyRaw) ? monthlyRaw : null,
        });
      }
      if (rows.length < pageSize) break;
      page += 1;
    }

    return out;
  },

  async listAllVoiceSettings(): Promise<RawTelnyxVoiceSetting[]> {
    const out: RawTelnyxVoiceSetting[] = [];
    let page = 1;
    const pageSize = 250;

    while (page <= 20) {
      try {
        const res = await telnyxRequest<{ data?: any[] }>(
          "/phone_numbers/voice",
          {
            params: {
              "page[number]": page,
              "page[size]": pageSize,
            },
          }
        );
        const rows = Array.isArray(res?.data) ? res.data : [];
        for (const r of rows) {
          const cf = r?.call_forwarding ?? {};
          const cnam = r?.cnam_listing ?? {};
          out.push({
            id: String(r.id ?? ""),
            phone_number: r.phone_number ? String(r.phone_number) : null,
            connection_id: r.connection_id ? String(r.connection_id) : null,
            customer_reference: r.customer_reference
              ? String(r.customer_reference)
              : null,
            call_forwarding_enabled: Boolean(cf.call_forwarding_enabled),
            forwards_to:
              cf.forwards_to && String(cf.forwards_to).trim()
                ? String(cf.forwards_to).trim()
                : null,
            forwarding_type: cf.forwarding_type
              ? String(cf.forwarding_type)
              : null,
            cnam_listing_enabled: Boolean(cnam.cnam_listing_enabled),
            cnam_listing_details:
              cnam.cnam_listing_details &&
              String(cnam.cnam_listing_details).trim()
                ? String(cnam.cnam_listing_details).trim()
                : null,
          });
        }
        if (rows.length < pageSize) break;
        page += 1;
      } catch {
        break;
      }
    }

    return out;
  },

  async updateVoiceSettings(
    telnyxPhoneId: string,
    params: {
      enabled?: boolean;
      forwardsTo?: string | null;
      forwardingType?: "always" | "on-failure";
      cnamListingEnabled?: boolean;
      cnamListingDetails?: string | null;
    }
  ) {
    const body: Record<string, unknown> = {};
    if (params.enabled !== undefined) {
      body.call_forwarding = {
        call_forwarding_enabled: params.enabled,
        forwards_to: params.enabled ? params.forwardsTo || "" : "",
        forwarding_type: params.forwardingType || "always",
      };
    }
    if (params.cnamListingEnabled !== undefined) {
      body.cnam_listing = {
        cnam_listing_enabled: params.cnamListingEnabled,
        ...(params.cnamListingEnabled && params.cnamListingDetails?.trim()
          ? {
              cnam_listing_details: params.cnamListingDetails
                .trim()
                .slice(0, 15),
            }
          : {}),
      };
    }
    return telnyxRequest(
      `/phone_numbers/${encodeURIComponent(telnyxPhoneId)}/voice`,
      {
        method: "PATCH",
        body,
      }
    );
  },

  async updatePhoneNumber(
    telnyxPhoneId: string,
    payload: {
      messaging_profile_id?: string | null;
      tags?: string[];
      customer_reference?: string | null;
    }
  ) {
    return telnyxRequest(`/phone_numbers/${encodeURIComponent(telnyxPhoneId)}`, {
      method: "PATCH",
      body: payload,
    });
  },

  async updatePhoneNumbersJob(params: {
    phoneNumbers: string[];
    tags?: string[];
    customerReference?: string | null;
  }): Promise<{ synced: boolean; warning?: string }> {
    try {
      await telnyxRequest("/phone_numbers/jobs/update_phone_numbers", {
        method: "POST",
        body: {
          phone_numbers: params.phoneNumbers,
          ...(params.tags !== undefined ? { tags: params.tags.slice(0, 25) } : {}),
          ...(params.customerReference !== undefined
            ? {
                customer_reference: (params.customerReference ?? "")
                  .trim()
                  .slice(0, 120),
              }
            : {}),
        },
      });
      return { synced: true };
    } catch (err: any) {
      return {
        synced: false,
        warning: err?.message || "Failed to sync tags to Telnyx",
      };
    }
  },

  async searchAvailableNumbers(params: {
    countryCode?: string;
    areaCode?: string;
    state?: string;
    phoneNumberType?: "local" | "toll_free";
    features?: string[];
    limit?: number;
  }): Promise<
    Array<{
      phoneNumber: string;
      phoneNumberType: string;
      region: string | null;
      rateCenter: string | null;
      monthlyCost: string;
      upfrontCost: string;
      currency: string;
      features: string[];
    }>
  > {
    const query: Record<string, string | number | string[] | undefined> = {
      "filter[country_code]": (params.countryCode || "US").toUpperCase(),
      "filter[phone_number_type]": params.phoneNumberType || "local",
      "filter[features][]":
        params.features && params.features.length > 0
          ? params.features
          : ["sms", "voice"],
      "page[limit]": Math.min(50, Math.max(5, params.limit || 20)),
    };

    if (params.areaCode?.trim()) {
      query["filter[national_destination_code]"] = params.areaCode
        .trim()
        .replace(/\D/g, "")
        .slice(0, 3);
    }
    if (params.state?.trim()) {
      query["filter[administrative_area]"] = params.state.trim().toUpperCase();
    }

    try {
      const res = await telnyxRequest<{ data?: any[] }>(
        "/available_phone_numbers",
        { params: query }
      );
      const rows = Array.isArray(res?.data) ? res.data : [];
      return rows.map((item) => {
        const regInfo = Array.isArray(item.region_information)
          ? item.region_information
          : [];
        const stateObj = regInfo.find(
          (r: any) => r.region_type === "state" || r.region_type === "country_code"
        );
        const rcObj = regInfo.find((r: any) => r.region_type === "rate_center");
        return {
          phoneNumber: String(item.phone_number ?? ""),
          phoneNumberType: String(
            item.phone_number_type ?? params.phoneNumberType ?? "local"
          ),
          region: stateObj?.region_name ? String(stateObj.region_name) : null,
          rateCenter: rcObj?.region_name ? String(rcObj.region_name) : null,
          monthlyCost: String(item.cost_information?.monthly_cost ?? "1.00"),
          upfrontCost: String(item.cost_information?.upfront_cost ?? "1.00"),
          currency: String(item.cost_information?.currency ?? "USD"),
          features: Array.isArray(item.features)
            ? item.features
                .map((f: any) => String(f?.name ?? f ?? ""))
                .filter(Boolean)
            : [],
        };
      });
    } catch (err: any) {
      if (String(err?.message || "").toLowerCase().includes("no numbers found")) {
        return [];
      }
      throw err;
    }
  },

  async createNumberOrder(params: {
    phoneNumbers: string[];
    messagingProfileId?: string | null;
    customerReference?: string | null;
  }) {
    const body: Record<string, unknown> = {
      phone_numbers: params.phoneNumbers.map((p) => ({ phone_number: p })),
    };
    if (params.messagingProfileId?.trim()) {
      body.messaging_profile_id = params.messagingProfileId.trim();
    }
    if (params.customerReference?.trim()) {
      body.customer_reference = params.customerReference.trim().slice(0, 120);
    }
    const res = await telnyxRequest<{ data?: any }>("/number_orders", {
      method: "POST",
      body,
    });
    return res?.data ?? res;
  },

  async releasePhoneNumber(
    telnyxPhoneId: string
  ): Promise<{ released: boolean; alreadyReleased: boolean }> {
    try {
      await telnyxRequest(
        `/phone_numbers/${encodeURIComponent(telnyxPhoneId)}`,
        { method: "DELETE" }
      );
      return { released: true, alreadyReleased: false };
    } catch (err: any) {
      if (err instanceof TelnyxApiError && err.status === 404) {
        return { released: false, alreadyReleased: true };
      }
      throw err;
    }
  },

  async listAllMessagingProfiles(): Promise<RawTelnyxProfile[]> {
    const out: RawTelnyxProfile[] = [];
    let page = 1;
    const pageSize = 250;

    while (page <= 20) {
      try {
        const res = await telnyxRequest<{ data?: any[] }>(
          "/messaging_profiles",
          {
            params: {
              "page[number]": page,
              "page[size]": pageSize,
            },
          }
        );
        const rows = Array.isArray(res?.data) ? res.data : [];
        for (const r of rows) {
          if (!r?.id) continue;
          out.push({
            id: String(r.id),
            name: String(r.name ?? "Unnamed Profile"),
            enabled: r.enabled !== false,
            webhook_url:
              r.webhook_url && String(r.webhook_url).trim()
                ? String(r.webhook_url).trim()
                : null,
            webhook_failover_url:
              r.webhook_failover_url && String(r.webhook_failover_url).trim()
                ? String(r.webhook_failover_url).trim()
                : null,
            whitelisted_destinations: Array.isArray(r.whitelisted_destinations)
              ? r.whitelisted_destinations.map(String)
              : ["US"],
            tcr_campaign_id: r.tcr_campaign_id
              ? String(r.tcr_campaign_id)
              : null,
            updated_at: r.updated_at ? String(r.updated_at) : null,
          });
        }
        if (rows.length < pageSize) break;
        page += 1;
      } catch {
        break;
      }
    }

    return out;
  },

  async createMessagingProfile(params: {
    name: string;
    webhookUrl?: string | null;
    webhookFailoverUrl?: string | null;
    whitelistedDestinations?: string[];
    tcrCampaignId?: string | null;
  }) {
    const destinations =
      Array.isArray(params.whitelistedDestinations) &&
      params.whitelistedDestinations.length > 0
        ? params.whitelistedDestinations
            .map((d) => String(d).trim().toUpperCase())
            .filter(Boolean)
        : ["US", "CA"];
    const res = await telnyxRequest<{ data?: any }>("/messaging_profiles", {
      method: "POST",
      body: {
        name: params.name.trim(),
        enabled: true,
        webhook_url: params.webhookUrl?.trim() || "",
        webhook_failover_url: params.webhookFailoverUrl?.trim() || "",
        webhook_api_version: "2",
        whitelisted_destinations: destinations,
        ...(params.tcrCampaignId?.trim()
          ? { tcr_campaign_id: params.tcrCampaignId.trim() }
          : {}),
      },
    });
    return res?.data ?? res;
  },

  async updateMessagingProfile(
    profileId: string,
    params: {
      name?: string;
      enabled?: boolean;
      webhookUrl?: string | null;
      webhookFailoverUrl?: string | null;
      whitelistedDestinations?: string[];
      tcrCampaignId?: string | null;
    }
  ) {
    const destinations =
      Array.isArray(params.whitelistedDestinations) &&
      params.whitelistedDestinations.length > 0
        ? params.whitelistedDestinations
            .map((d) => String(d).trim().toUpperCase())
            .filter(Boolean)
        : undefined;
    const res = await telnyxRequest<{ data?: any }>(
      `/messaging_profiles/${encodeURIComponent(profileId)}`,
      {
        method: "PATCH",
        body: {
          ...(params.name !== undefined ? { name: params.name.trim() } : {}),
          ...(params.enabled !== undefined ? { enabled: params.enabled } : {}),
          ...(params.webhookUrl !== undefined
            ? { webhook_url: params.webhookUrl?.trim() || "" }
            : {}),
          ...(params.webhookFailoverUrl !== undefined
            ? { webhook_failover_url: params.webhookFailoverUrl?.trim() || "" }
            : {}),
          ...(destinations
            ? { whitelisted_destinations: destinations }
            : {}),
          ...(params.tcrCampaignId !== undefined
            ? { tcr_campaign_id: params.tcrCampaignId?.trim() || null }
            : {}),
        },
      }
    );
    return res?.data ?? res;
  },

  async list10DlcBrands(): Promise<RawTelnyxBrand[]> {
    const out: RawTelnyxBrand[] = [];
    let page = 1;
    const recordsPerPage = 100;
    while (page <= 10) {
      try {
        const res = await telnyxRequest<any>("/10dlc/brand", {
          params: { page, recordsPerPage },
        });
        const rows = Array.isArray(res?.records)
          ? res.records
          : Array.isArray(res?.data)
            ? res.data
            : [];
        for (const b of rows) {
          const id = String(b?.brandId ?? b?.id ?? "").trim();
          if (!id) continue;
          out.push({
            brandId: id,
            displayName: String(
              b?.displayName ?? b?.companyName ?? id
            ).trim(),
            companyName: b?.companyName ? String(b.companyName) : null,
            ein: b?.ein ? String(b.ein) : null,
            status: b?.identityStatus
              ? String(b.identityStatus)
              : b?.status
                ? String(b.status)
                : null,
          });
        }
        if (rows.length < recordsPerPage) break;
        page += 1;
      } catch {
        break;
      }
    }
    return out;
  },

  async list10DlcCampaigns(brandIds?: string[]): Promise<RawTelnyxCampaign[]> {
    const out: RawTelnyxCampaign[] = [];
    const seen = new Set<string>();

    let targetBrandIds = (brandIds ?? []).filter(Boolean);
    if (targetBrandIds.length === 0) {
      const brands = await this.list10DlcBrands();
      targetBrandIds = brands.map((b) => b.brandId);
    }

    for (const brandId of targetBrandIds) {
      let page = 1;
      const recordsPerPage = 100;
      while (page <= 10) {
        try {
          const res = await telnyxRequest<any>("/10dlc/campaign", {
            params: { brandId, page, recordsPerPage },
          });
          const rows = Array.isArray(res?.records)
            ? res.records
            : Array.isArray(res?.data)
              ? res.data
              : [];
          for (const c of rows) {
            const id = String(c?.campaignId ?? c?.id ?? "").trim();
            if (!id || seen.has(id)) continue;
            seen.add(id);
            const feeNum = Number(c?.monthlyFee ?? NaN);
            const usecaseStr = c?.usecase ? String(c.usecase) : null;
            const inferredFee =
              usecaseStr &&
              (usecaseStr.toUpperCase().includes("LOW_VOLUME") ||
                usecaseStr.toUpperCase().includes("SOLE_PROPRIETOR"))
                ? 1.5
                : 10.0;
            out.push({
              campaignId: id,
              tcrCampaignId: c?.tcrCampaignId ? String(c.tcrCampaignId) : null,
              brandId: c?.brandId ? String(c.brandId) : brandId,
              usecase: usecaseStr,
              description: c?.description ? String(c.description) : null,
              status: String(
                c?.campaignStatus ?? c?.status ?? "ACTIVE"
              ).toUpperCase(),
              tmobileStatus: c?.mnoMetadata?.["10035"]?.status
                ? String(c.mnoMetadata["10035"].status)
                : null,
              attStatus: c?.mnoMetadata?.["10017"]?.status
                ? String(c.mnoMetadata["10017"].status)
                : null,
              createDate: c?.createDate ? String(c.createDate) : null,
              monthlyFee: Number.isFinite(feeNum) ? feeNum : inferredFee,
              billedDate: c?.billedDate ? String(c.billedDate) : null,
              nextRenewalDate: c?.nextRenewalOrExpirationDate
                ? String(c.nextRenewalOrExpirationDate)
                : null,
              autoRenewal: c?.autoRenewal !== false,
            });
          }
          if (rows.length < recordsPerPage) break;
          page += 1;
        } catch {
          break;
        }
      }
    }
    return out;
  },

  async listAllPhoneNumberCampaignAssignments(campaignIdFilter?: string): Promise<
    Array<{
      phoneNumber: string;
      campaignId: string;
      assignmentStatus: string | null;
      tmobileStatus: string | null;
      attStatus: string | null;
    }>
  > {
    const out: Array<{
      phoneNumber: string;
      campaignId: string;
      assignmentStatus: string | null;
      tmobileStatus: string | null;
      attStatus: string | null;
    }> = [];

    let page = 1;
    const recordsPerPage = 200;
    while (page <= 20) {
      try {
        const res = await telnyxRequest<any>("/10dlc/phone_number_campaigns", {
          params: {
            page,
            recordsPerPage,
            ...(campaignIdFilter
              ? { "filter[telnyx_campaign_id]": campaignIdFilter }
              : {}),
          },
        });
        const rows = Array.isArray(res?.records)
          ? res.records
          : Array.isArray(res?.data?.records)
            ? res.data.records
            : Array.isArray(res?.data)
              ? res.data
              : [];
        for (const r of rows) {
          const phone = String(
            r?.phoneNumber ?? r?.phone_number ?? ""
          ).trim();
          const cid = String(
            r?.telnyxCampaignId ??
              r?.telnyx_campaign_id ??
              r?.campaignId ??
              r?.campaign_id ??
              campaignIdFilter ??
              ""
          ).trim();
          if (!phone || !cid) continue;
          out.push({
            phoneNumber: phone,
            campaignId: cid,
            assignmentStatus:
              r?.assignmentStatus ?? r?.assignment_status ?? null,
            tmobileStatus:
              r?.tmobileNumberMappingStatus ??
              r?.tmobile_number_mapping_status ??
              null,
            attStatus:
              r?.attNumberMappingStatus ??
              r?.att_number_mapping_status ??
              null,
          });
        }
        if (rows.length < recordsPerPage) break;
        page += 1;
      } catch {
        break;
      }
    }

    return out;
  },

  async assignPhoneNumberToCampaign(params: {
    phoneNumber: string;
    campaignId: string;
    messagingProfileId?: string | null;
  }) {
    if (params.messagingProfileId) {
      try {
        return await telnyxRequest("/10dlc/phoneNumberAssignmentByProfile", {
          method: "POST",
          body: {
            messagingProfileId: params.messagingProfileId,
            campaignId: params.campaignId,
          },
        });
      } catch {
        // Fallback to direct phoneNumber assignment endpoint
      }
    }
    return telnyxRequest("/10dlc/phone_number_campaigns", {
      method: "POST",
      body: {
        phoneNumber: params.phoneNumber,
        campaignId: params.campaignId,
      },
    });
  },

  async unassignPhoneNumberFromCampaign(
    phoneNumber: string
  ): Promise<{ unassigned: boolean; alreadyUnassigned: boolean }> {
    try {
      await telnyxRequest(
        `/10dlc/phoneNumberCampaign/${encodeURIComponent(phoneNumber)}`,
        { method: "DELETE" }
      );
      return { unassigned: true, alreadyUnassigned: false };
    } catch (err: any) {
      if (err instanceof TelnyxApiError && err.status === 404) {
        return { unassigned: false, alreadyUnassigned: true };
      }
      throw err;
    }
  },

  async searchMdrs(params?: {
    cli?: string;
    cld?: string;
    dateRange?: string;
    pageSize?: number;
    pageNumber?: number;
  }): Promise<RawTelnyxMdr[]> {
    const pageSize = Math.min(100, Math.max(1, params?.pageSize ?? 50));
    const pageNumber = Math.max(1, params?.pageNumber ?? 1);

    try {
      const res = await telnyxRequest<{ data?: any[] }>("/detail_records", {
        params: {
          "filter[record_type]": "messaging",
          sort: "-created_at",
          "page[size]": pageSize,
          "page[number]": pageNumber,
          ...(params?.cli?.trim() ? { "filter[cli]": params.cli.trim() } : {}),
          ...(params?.cld?.trim() ? { "filter[cld]": params.cld.trim() } : {}),
          ...(params?.dateRange?.trim()
            ? { "filter[date_range]": params.dateRange.trim() }
            : {}),
        },
        timeoutMs: 18_000,
      });

      const rows = Array.isArray(res?.data) ? res.data : [];
      return rows
        .map((r) => {
          const uuid = String(r?.uuid ?? r?.id ?? "").trim();
          const rawDir = String(r?.direction ?? "").trim().toLowerCase();
          const direction: "inbound" | "outbound" =
            rawDir.includes("in") || rawDir === "terminating"
              ? "inbound"
              : "outbound";
          const partsNum = Number(r?.parts ?? r?.segments ?? 1);
          const baseCost = Number(r?.cost ?? r?.amount ?? r?.rate ?? 0) || 0;
          const carrierFee = Number(r?.carrier_fee ?? 0) || 0;
          const costNum = baseCost > 0 ? baseCost + carrierFee : carrierFee;
          const rawStatus =
            (r?.delivery_status && String(r.delivery_status).trim()) ||
            (r?.status && String(r.status).trim()) ||
            "unknown";
          const carrierLabel =
            (r?.normalized_carrier && String(r.normalized_carrier).trim()) ||
            (r?.carrier && String(r.carrier).trim()) ||
            null;
          const errorsVal = Array.isArray(r?.errors) && r.errors.length > 0
            ? r.errors.map((e: any) => String(e?.title ?? e?.code ?? e)).join("; ")
            : typeof r?.errors === "string" && r.errors.trim()
              ? r.errors.trim()
              : null;

          return {
            uuid,
            direction,
            cli: r?.cli != null ? String(r.cli) : null,
            cld: r?.cld != null ? String(r.cld) : null,
            created_at: r?.created_at
              ? String(r.created_at)
              : r?.sent_at
                ? String(r.sent_at)
                : null,
            sent_at: r?.sent_at ? String(r.sent_at) : null,
            completed_at: r?.completed_at ? String(r.completed_at) : null,
            delivery_status: rawStatus.toLowerCase(),
            carrier: carrierLabel,
            cost: Number.isFinite(costNum) ? Math.abs(costNum) : 0,
            currency: r?.currency ? String(r.currency) : "USD",
            parts: Number.isFinite(partsNum) && partsNum > 0 ? partsNum : 1,
            message_type: r?.message_type ? String(r.message_type) : "SMS",
            profile_id: r?.profile_id ? String(r.profile_id) : null,
            errors: errorsVal,
          };
        })
        .filter((r) => Boolean(r.uuid && r.created_at));
    } catch {
      return [];
    }
  },

  async retrieveMessage(
    messageId: string
  ): Promise<{ data: Record<string, any> } | null> {
    try {
      const res = await telnyxRequest<{ data?: Record<string, any> }>(
        `/messages/${encodeURIComponent(messageId.trim())}`,
        { timeoutMs: 12_000 }
      );
      return res?.data ? { data: res.data } : null;
    } catch (err: any) {
      if (err instanceof TelnyxApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  },

  async sendMessage(params: {
    from: string;
    to: string;
    text: string;
    messagingProfileId?: string | null;
    webhookUrl?: string | null;
  }) {
    const body: Record<string, unknown> = {
      from: params.from,
      to: params.to,
      text: params.text,
    };
    if (params.messagingProfileId?.trim()) {
      body.messaging_profile_id = params.messagingProfileId.trim();
    }
    if (params.webhookUrl?.trim()) {
      body.webhook_url = params.webhookUrl.trim();
    }
    const res = await telnyxRequest<{ data?: Record<string, any> }>(
      "/messages",
      {
        method: "POST",
        body,
      }
    );
    return (res?.data ?? res ?? {}) as Record<string, any>;
  },

  async searchVoiceCdrs(params?: {
    cli?: string;
    cld?: string;
    dateRange?: string;
    pageSize?: number;
    pageNumber?: number;
  }): Promise<RawTelnyxCdr[]> {
    const pageSize = Math.min(100, Math.max(1, params?.pageSize ?? 50));
    const pageNumber = Math.max(1, params?.pageNumber ?? 1);
    const recordTypes = ["sip-trunking", "call-control"];
    const lists: RawTelnyxCdr[][] = [];

    for (const rt of recordTypes) {
      try {
        const res = await telnyxRequest<{ data?: any[] }>("/detail_records", {
          params: {
            "filter[record_type]": rt,
            sort: "-started_at",
            "page[size]": pageSize,
            "page[number]": pageNumber,
            ...(params?.cli?.trim()
              ? { "filter[cli]": params.cli.trim() }
              : {}),
            ...(params?.cld?.trim()
              ? { "filter[cld]": params.cld.trim() }
              : {}),
            ...(params?.dateRange?.trim()
              ? { "filter[date_range]": params.dateRange.trim() }
              : {}),
          },
          timeoutMs: 18_000,
        });
        const rows = Array.isArray(res?.data) ? res.data : [];
        lists.push(
          rows
            .map((r) => {
              const id = String(
                r?.id ?? r?.uuid ?? r?.call_leg_id ?? ""
              ).trim();
              const startedAt = r?.started_at
                ? String(r.started_at)
                : r?.created_at
                  ? String(r.created_at)
                  : "";
              const rawDir = String(r?.direction ?? "").toLowerCase();
              const direction: "inbound" | "outbound" =
                rawDir.includes("out") || rawDir === "originating"
                  ? "outbound"
                  : "inbound";
              const dur = Number(r?.call_sec ?? r?.duration ?? 0);
              const billed = Number(r?.billed_sec ?? dur);
              const costNum = Number(r?.cost ?? r?.billed_cost ?? r?.rate ?? 0);
              const cfPhone =
                (r?.cf_number && String(r.cf_number).trim()) ||
                (r?.dest_number && String(r.dest_number).trim()) ||
                null;
              return {
                id:
                  id ||
                  `${rt}:${startedAt}:${r?.cli ?? ""}:${r?.cld ?? ""}`,
                record_type: String(r?.record_type ?? rt),
                direction,
                cli: r?.cli != null ? String(r.cli) : null,
                cld: r?.cld != null ? String(r.cld) : null,
                cf_number: cfPhone,
                started_at: startedAt,
                answered_at: r?.answered_at ? String(r.answered_at) : null,
                finished_at: r?.finished_at ? String(r.finished_at) : null,
                duration_sec: Number.isFinite(dur) ? Math.max(0, dur) : 0,
                billed_sec: Number.isFinite(billed) ? Math.max(0, billed) : 0,
                status: String(
                  (r?.status && String(r.status).trim()) ||
                    (r?.hangup_cause && String(r.hangup_cause).trim()) ||
                    (r?.connected ? "answered" : "completed")
                ),
                cost: Number.isFinite(costNum) ? Math.abs(costNum) : 0,
                currency: r?.currency ? String(r.currency) : "USD",
              };
            })
            .filter((r) => Boolean(r.started_at))
        );
      } catch {
        // continue
      }
    }

    const merged = lists.flat();
    merged.sort((a, b) => b.started_at.localeCompare(a.started_at));
    return merged;
  },

  async getAutoRechargePrefs(): Promise<{
    id: string | null;
    enabled: boolean;
    thresholdAmount: number;
    rechargeAmount: number;
    preference: string | null;
    invoiceEnabled: boolean;
  } | null> {
    try {
      const res = await telnyxRequest<{ data?: Record<string, any> }>(
        "/payment/auto_recharge_prefs",
        { timeoutMs: 10_000 }
      );
      const d = res?.data ?? {};
      return {
        id: d.id ? String(d.id) : null,
        enabled: Boolean(d.enabled),
        thresholdAmount: Number(d.threshold_amount ?? 0) || 0,
        rechargeAmount: Number(d.recharge_amount ?? 0) || 0,
        preference: d.preference ? String(d.preference) : null,
        invoiceEnabled: Boolean(d.invoice_enabled),
      };
    } catch {
      return null;
    }
  },

  async listInvoices(maxPages = 3): Promise<
    Array<{
      invoiceId: string;
      fileId: string | null;
      periodStart: string;
      periodEnd: string;
      paid: boolean;
    }>
  > {
    const out: Array<{
      invoiceId: string;
      fileId: string | null;
      periodStart: string;
      periodEnd: string;
      paid: boolean;
    }> = [];
    let page = 1;
    const pageSize = 50;

    while (page <= maxPages) {
      try {
        const res = await telnyxRequest<{ data?: any[] }>("/invoices", {
          params: {
            "page[number]": page,
            "page[size]": pageSize,
            sort: "-period_start",
          },
          timeoutMs: 15_000,
        });
        const rows = Array.isArray(res?.data) ? res.data : [];
        for (const r of rows) {
          const id = String(r?.invoice_id ?? r?.id ?? "").trim();
          const periodStart = String(r?.period_start ?? "").trim();
          const periodEnd = String(r?.period_end ?? "").trim();
          if (!id || !periodStart) continue;
          out.push({
            invoiceId: id,
            fileId: r?.file_id ? String(r.file_id) : null,
            periodStart,
            periodEnd,
            paid: Boolean(r?.paid),
          });
        }
        if (rows.length < pageSize) break;
        page += 1;
      } catch {
        break;
      }
    }

    return out;
  },

  async getInvoiceDownloadLink(invoiceId: string): Promise<{
    invoiceId: string;
    periodStart: string | null;
    periodEnd: string | null;
    downloadUrl: string;
  }> {
    const res = await telnyxRequest<{ data?: Record<string, any> }>(
      `/invoices/${encodeURIComponent(invoiceId.trim())}`,
      {
        params: { action: "link" },
        timeoutMs: 15_000,
      }
    );
    const d = res?.data ?? {};
    const downloadUrl = String(d.download_url ?? "").trim();
    if (!downloadUrl) {
      throw new TelnyxApiError(
        "Telnyx did not return a download link for this invoice.",
        404
      );
    }
    return {
      invoiceId: String(d.invoice_id ?? invoiceId),
      periodStart: d.period_start ? String(d.period_start) : null,
      periodEnd: d.period_end ? String(d.period_end) : null,
      downloadUrl,
    };
  },

  async listBillingGroups(): Promise<
    Array<{ id: string; name: string; createdAt: string | null }>
  > {
    try {
      const res = await telnyxRequest<{ data?: any[] }>("/billing_groups", {
        params: { "page[number]": 1, "page[size]": 100 },
        timeoutMs: 12_000,
      });
      const rows = Array.isArray(res?.data) ? res.data : [];
      return rows
        .filter((r) => r?.id && !r?.deleted_at)
        .map((r) => ({
          id: String(r.id),
          name: String(r.name ?? "Unnamed Billing Group"),
          createdAt: r.created_at ? String(r.created_at) : null,
        }));
    } catch {
      return [];
    }
  },

  async getChargesSummary(
    startDate: string,
    endDate: string
  ): Promise<Record<string, any> | null> {
    try {
      const res = await telnyxRequest<{ data?: Record<string, any> }>(
        "/charges_summary",
        {
          params: { start_date: startDate, end_date: endDate },
          timeoutMs: 25_000,
        }
      );
      return res?.data ?? null;
    } catch {
      return null;
    }
  },

  async getChargesBreakdown(
    startDate: string,
    endDate: string
  ): Promise<Array<Record<string, any>>> {
    try {
      const res = await telnyxRequest<any>("/charges_breakdown", {
        params: { start_date: startDate, end_date: endDate },
        timeoutMs: 25_000,
      });
      const list = res?.data?.results ?? res?.results ?? [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },

  async getMdrUsageSyncReport(params: {
    startDateIso: string;
    endDateIso: string;
    aggregationType?: "NO_AGGREGATION" | "PROFILE" | "TAGS";
  }): Promise<Array<Record<string, any>>> {
    try {
      const res = await telnyxRequest<any>("/reports/mdr_usage_reports/sync", {
        params: {
          start_date: params.startDateIso,
          end_date: params.endDateIso,
          aggregation_type: params.aggregationType ?? "PROFILE",
        },
        timeoutMs: 25_000,
      });
      const list = res?.data?.result ?? res?.result ?? [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },

  async getCdrUsageSyncReport(params: {
    startDateIso: string;
    endDateIso: string;
    aggregationType?:
      | "NO_AGGREGATION"
      | "CONNECTION"
      | "TAG"
      | "BILLING_GROUP";
  }): Promise<Array<Record<string, any>>> {
    try {
      const res = await telnyxRequest<any>("/reports/cdr_usage_reports/sync", {
        params: {
          start_date: params.startDateIso,
          end_date: params.endDateIso,
          product_breakdown: "NO_BREAKDOWN",
          aggregation_type: params.aggregationType ?? "CONNECTION",
        },
        timeoutMs: 25_000,
      });
      const list = res?.data?.result ?? res?.result ?? [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },
};
