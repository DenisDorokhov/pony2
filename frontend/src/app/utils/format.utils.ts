import {TranslateService} from '@ngx-translate/core';

export function formatFileSize(bytes: number): string {
  const units: string[] = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size: number = bytes;
  let unitIndex = 0;
  while (Number(size.toFixed(1)) >= 1000 && unitIndex < units.length - 1) {
    size /= 1000;
    unitIndex++;
  }
  return `${Number(size.toFixed(1))}${units[unitIndex]}`;
}

export function formatDuration(durationSeconds: number, translateService: TranslateService, format: 'full' | 'compact' = 'full') {
  const days = Math.floor(durationSeconds / (3600*24));
  const hours = Math.floor(durationSeconds % (3600*24) / 3600);
  const minutes = Math.floor(durationSeconds % 3600 / 60);
  const seconds = Math.floor(durationSeconds % 60);
  const translationKey = format === 'compact' ? 'shared.difference' : 'shared.duration';
  const parts: string[] = [];
  if (days) {
    parts.push(translateService.instant(`${translationKey}.days`, {value: days}));
  }
  if (hours) {
    parts.push(translateService.instant(`${translationKey}.hours`, {value: hours}));
  }
  if (minutes) {
    parts.push(translateService.instant(`${translationKey}.minutes`, {value: minutes}));
  }
  if (seconds || parts.length === 0) {
    parts.push(translateService.instant(`${translationKey}.seconds`, {value: seconds}));
  }
  return parts.join(' ');
}

export function formatCompactDuration(durationSeconds: number, translateService: TranslateService) {
  if (durationSeconds >= 3600) {
    return translateService.instant('shared.difference.hours', {value: Math.floor(durationSeconds / 3600)});
  } else if (durationSeconds >= 60) {
    return translateService.instant('shared.difference.minutes', {value: Math.floor(durationSeconds / 60)});
  } else {
    return translateService.instant('shared.difference.seconds', {value: Math.floor(durationSeconds)});
  }
}

export function formatTimeDifference(differenceSeconds: number, translateService: TranslateService) {
  const years = Math.floor(differenceSeconds / (3600*24*365));
  const months = Math.floor(differenceSeconds / (3600*24*30));
  const days = Math.floor(differenceSeconds / (3600*24));
  const hours = Math.floor(differenceSeconds % (3600*24) / 3600);
  const minutes = Math.floor(differenceSeconds % 3600 / 60);
  const seconds = Math.floor(differenceSeconds % 60);
  if (years >= 1) {
    return translateService.instant('shared.difference.years', {value: years});
  } else if (months >= 1) {
    return translateService.instant('shared.difference.months', {value: months});
  } else if (days >= 1) {
    return translateService.instant('shared.difference.days', {value: days});
  } else if (hours >= 1) {
    return translateService.instant('shared.difference.hours', {value: hours});
  } else if (minutes >= 1) {
    return translateService.instant('shared.difference.minutes', {value: minutes});
  } else {
    return translateService.instant('shared.difference.seconds', {value: seconds});
  }
}
