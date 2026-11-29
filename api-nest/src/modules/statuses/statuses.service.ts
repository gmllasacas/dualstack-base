import {
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { ERROR_CODES } from '../../common/constants/error-codes.js';
import { I18nService } from '../../common/i18n/i18n.service.js';
import type { StatusEntityType } from './dto/get-statuses-query.dto.js';

export interface StatusItem {
  id: string;
  entityType: string;
  code: string;
  label: string;
  description: string | null;
  sortOrder: number;
  isDefault: boolean;
}

interface RawStatusRow {
  id: string;
  entityType: string;
  code: string;
  label: string;
  description: string | null;
  sortOrder: number | string;
  isDefault: boolean | number;
}

@Injectable()
export class StatusesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly i18n: I18nService,
  ) {}

  async findAll(entityType?: StatusEntityType): Promise<StatusItem[]> {
    const query = this.dataSource
      .createQueryBuilder()
      .select([
        's.id AS "id"',
        's.entity_type AS "entityType"',
        's.code AS "code"',
        's.label AS "label"',
        's.description AS "description"',
        's.sort_order AS "sortOrder"',
        's.is_default AS "isDefault"',
      ])
      .from('statuses', 's')
      .orderBy('s.entity_type', 'ASC')
      .addOrderBy('s.sort_order', 'ASC');

    if (entityType) {
      query.where('s.entity_type = :entityType', { entityType });
    }

    const rows = await query.getRawMany<RawStatusRow>();
    return rows.map((row) => {
      const i18nKey = `statuses.${row.entityType}.${row.code}`;
      const translatedLabel = this.i18n.translate(i18nKey);
      return {
        id: row.id,
        entityType: row.entityType,
        code: row.code,
        label: translatedLabel === i18nKey ? row.label : translatedLabel,
        description: row.description ?? null,
        sortOrder: Number(row.sortOrder),
        isDefault: Boolean(row.isDefault),
      };
    });
  }

  async resolveStatusId(
    entityType: StatusEntityType,
    code?: string,
  ): Promise<{ id: string; code: string }> {
    const query = this.dataSource
      .createQueryBuilder()
      .select(['s.id AS "id"', 's.code AS "code"'])
      .from('statuses', 's')
      .where('s.entity_type = :entityType', { entityType });

    if (code) {
      query.andWhere('s.code = :code', { code });
    } else {
      query.orderBy('s.is_default', 'DESC').addOrderBy('s.sort_order', 'ASC');
    }

    const row = await query.getRawOne<{ id: string; code: string }>();
    if (!row) {
      throw new UnprocessableEntityException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: this.i18n.translate('errors.validationFailed'),
        details: [
          {
            field: 'status',
            message: this.i18n.translate('validation.invalidStatusCode'),
          },
        ],
      });
    }

    return row;
  }
}
