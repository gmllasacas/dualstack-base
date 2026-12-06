import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.validation.js';
import { ERROR_CODES, type ErrorCode } from '../constants/error-codes.js';
import { enMessages, type LocaleMessages } from './locales/en.js';
import { esMessages } from './locales/es.js';

export type AppLocale = 'en' | 'es';

const LOCALE_MAP: Record<AppLocale, LocaleMessages> = {
  en: enMessages,
  es: esMessages,
};

const ERROR_CODE_DEFAULT_KEY: Record<ErrorCode, keyof LocaleMessages['errors']> = {
  [ERROR_CODES.BAD_REQUEST]: 'badRequest',
  [ERROR_CODES.UNAUTHORIZED]: 'unauthorized',
  [ERROR_CODES.TOKEN_EXPIRED]: 'tokenExpired',
  [ERROR_CODES.FORBIDDEN]: 'forbidden',
  [ERROR_CODES.NOT_FOUND]: 'notFound',
  [ERROR_CODES.CONFLICT]: 'conflict',
  [ERROR_CODES.VALIDATION_ERROR]: 'validationFailed',
  [ERROR_CODES.RATE_LIMITED]: 'rateLimited',
  [ERROR_CODES.INTERNAL_ERROR]: 'internalError',
};

const GENERIC_NEST_MESSAGES = new Set([
  'Bad Request',
  'Unauthorized',
  'Forbidden resource',
  'Forbidden',
  'Not Found',
  'Conflict',
  'ThrottlerException: Too Many Requests',
  'Unprocessable Entity',
  'Internal Server Error',
]);

@Injectable()
export class I18nService {
  private readonly locale: AppLocale;

  constructor(
    @Optional() configService?: ConfigService<AppEnv, true>,
  ) {
    const configured = configService?.get('APP_LOCALE', { infer: true });
    this.locale = configured === 'en' ? 'en' : 'es';
  }

  getLocale(): AppLocale {
    return this.locale;
  }

  translate(
    key: string,
    params: Record<string, string | number> = {},
  ): string {
    const messages = LOCALE_MAP[this.locale];
    const [section, ...rest] = key.split('.');
    const subKey = rest.join('.');

    let template: string | undefined;
    if (section === 'errors' && subKey in messages.errors) {
      template = messages.errors[subKey as keyof LocaleMessages['errors']];
    } else if (section === 'validation' && subKey in messages.validation) {
      template =
        messages.validation[subKey as keyof LocaleMessages['validation']];
    } else if (section === 'statuses' && subKey in messages.statuses) {
      template = messages.statuses[subKey as keyof LocaleMessages['statuses']];
    }

    if (!template) {
      return key;
    }

    return Object.entries(params).reduce(
      (acc, [paramKey, paramValue]) =>
        acc.replaceAll(`{${paramKey}}`, String(paramValue)),
      template,
    );
  }

  translateValidationConstraint(
    constraintKey: string,
    field: string,
    rawMessage: string,
  ): string {
    if (rawMessage.startsWith('i18n:')) {
      return this.translate(rawMessage.slice(5), { field, minLength: 8 });
    }

    const validationMessages = LOCALE_MAP[this.locale].validation;
    if (constraintKey in validationMessages) {
      return this.translate(`validation.${constraintKey}`, { field });
    }

    return this.locale === 'en'
      ? rawMessage
      : this.translate('validation.fallback', { field });
  }

  translateErrorMessage(code: ErrorCode, rawMessage?: string): string {
    if (rawMessage?.startsWith('i18n:')) {
      return this.translate(rawMessage.slice(5));
    }

    if (
      !rawMessage ||
      GENERIC_NEST_MESSAGES.has(rawMessage) ||
      rawMessage.startsWith('Cannot ')
    ) {
      return this.translate(`errors.${ERROR_CODE_DEFAULT_KEY[code]}`);
    }

    return rawMessage;
  }
}
