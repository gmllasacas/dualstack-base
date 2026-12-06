"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, resolveApiAssetUrl } from "@/lib/api/client";
import type { PublicConfiguration } from "@/lib/api/types";
import { messages } from "@/lib/i18n/messages";

const DEFAULT_PUBLIC_CONFIG: PublicConfiguration = {
  siteTitle: messages.appName,
  siteSubtitle: messages.adminConsole,
  siteIcon: "/favicon.ico",
  siteLogo: null,
  siteLoginImage: "/login-bg.jpg",
  generalTimezone: "UTC",
  generalDateFormat: "YYYY-MM-DD",
  generalDefaultPageSize: "20",
  systemMaintenanceMode: "false",
  systemMaintenanceMessage: null,
  securityPasswordMinLength: "10",
  legalTermsOfService: null,
  legalPrivacyPolicy: null,
};

export function usePublicConfiguration() {
  const query = useQuery({
    queryKey: ["configuration-public"],
    queryFn: async () => {
      const res = await apiRequest<PublicConfiguration>(
        "/configuration/public",
        {
          method: "GET",
          skipAuthRefresh: true,
        }
      );
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const raw = query.data ?? DEFAULT_PUBLIC_CONFIG;

  return {
    config: {
      ...raw,
      siteIcon: resolveApiAssetUrl(raw.siteIcon),
      siteLogo: resolveApiAssetUrl(raw.siteLogo),
      siteLoginImage: resolveApiAssetUrl(raw.siteLoginImage),
    },
    isLoading: query.isLoading,
  };
}

export function BrandingEffect() {
  const pathname = usePathname();
  const { config } = usePublicConfiguration();

  useEffect(() => {
    if (config.siteTitle) {
      document.title = config.siteTitle;
    }

    if (config.siteIcon) {
      let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
      }
      link.href = config.siteIcon;
    }
  }, [config.siteTitle, config.siteIcon, pathname]);

  return null;
}
