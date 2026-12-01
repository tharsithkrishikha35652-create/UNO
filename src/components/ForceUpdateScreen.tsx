import React, { useEffect } from 'react';
import CalCreditLogo from './CalCreditLogo';
import { Download, RefreshCw } from 'lucide-react';
import type { AppVersionConfig } from '../versionUtils';
import { trackEvent } from '../analytics';

interface ForceUpdateScreenProps {
  currentVersion: string;
  config: AppVersionConfig;
  onRetry?: () => void;
}

export const ForceUpdateScreen: React.FC<ForceUpdateScreenProps> = ({
  currentVersion,
  config,
  onRetry,
}) => {
  const isMaintenance = Boolean(config.maintenanceMode);

  // Detect Google Drive link or primary update link
  const driveLink = config.driveUrl || (config.updateUrl?.includes('drive.google.com') ? config.updateUrl : '');
  const activeDownloadUrl = driveLink || config.updateUrl;

  useEffect(() => {
    trackEvent('force_update_shown', {
      mode: isMaintenance ? 'maintenance' : 'update',
      current_version: currentVersion,
      minimum_version: config.minimumVersion,
    });
  }, [isMaintenance, currentVersion, config.minimumVersion]);

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#14110F]/70 p-4 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="version-gate-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#1B1815]/12 dark:border-[#F5EEDC]/12 bg-[#F7F1E1] text-[#1B1815] dark:bg-[#1C1815] dark:text-[#F5EEDC] p-5 sm:p-6 shadow-2xl text-left">
        {/* Top Brand Row */}
        <div className="flex items-center justify-between pb-4 border-b border-[#1B1815]/10 dark:border-[#F5EEDC]/10">
          <CalCreditLogo markSize={42} wordHeight={24} gap={10} />
          <span className="font-mono text-[11px] font-semibold tracking-wider uppercase text-[#1B1815]/50 dark:text-[#F5EEDC]/50">
            v{currentVersion}
          </span>
        </div>

        {/* Editorial Body */}
        <div className="pt-5">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#E23B22]">
            {isMaintenance ? 'Scheduled Maintenance' : `Update · v${config.minimumVersion}`}
          </p>

          <h1
            id="version-gate-title"
            className="mt-2 text-2xl font-extrabold tracking-tight leading-tight text-[#1B1815] dark:text-[#F5EEDC]"
          >
            {isMaintenance ? 'Back in a moment.' : 'Update to keep calculating.'}
          </h1>

          <p className="mt-2.5 text-sm leading-relaxed text-[#1B1815]/70 dark:text-[#F5EEDC]/70">
            {isMaintenance
              ? config.maintenanceMessage ||
                'CalCredit is undergoing brief maintenance to keep your marks and grade calculations accurate.'
              : config.releaseNotes ||
                'This older build is no longer supported. Install the latest version to stay aligned with current Anna University regulations.'}
          </p>

          {!isMaintenance && (
            <dl className="mt-5 grid grid-cols-2 border-y border-[#1B1815]/12 dark:border-[#F5EEDC]/12 py-3">
              <div className="pr-4 border-r border-[#1B1815]/12 dark:border-[#F5EEDC]/12">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#1B1815]/50 dark:text-[#F5EEDC]/50">
                  Installed
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#1B1815] dark:text-[#F5EEDC]">
                  v{currentVersion}
                </dd>
              </div>
              <div className="pl-4">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#1B1815]/50 dark:text-[#F5EEDC]/50">
                  Required
                </dt>
                <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#E23B22]">
                  v{config.minimumVersion}
                </dd>
              </div>
            </dl>
          )}
        </div>

        {/* Actions */}
        <div className="mt-5 space-y-2">
          {isMaintenance ? (
            onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1B1815] text-[#F7F1E1] dark:bg-[#F5EEDC] dark:text-[#14110F] px-5 py-3 text-sm font-bold transition-opacity hover:opacity-90 active:scale-[0.99] cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Check Again</span>
              </button>
            )
          ) : (
            <>
              {activeDownloadUrl && (
                <a
                  href={activeDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E23B22] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#c9311a] active:scale-[0.99] cursor-pointer"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Download Latest Version</span>
                </a>
              )}
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="flex min-h-9 w-full items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-[#1B1815]/60 hover:text-[#1B1815] dark:text-[#F5EEDC]/60 dark:hover:text-[#F5EEDC] transition-colors cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Re-check version</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
