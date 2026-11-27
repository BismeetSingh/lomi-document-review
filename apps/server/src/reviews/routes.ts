import { Router, json } from 'express';
import { db } from '../db.js';

export const reviewsRouter = Router();

reviewsRouter.post('/:id/review', json({ limit: '16kb' }), async (req, res) => {
  const { decision, correctedValue, note } = req.body ?? {};
  const validCorrection = (typeof correctedValue === 'string' && correctedValue.trim() !== '')
    || (typeof correctedValue === 'number' && Number.isFinite(correctedValue));
  if ((decision !== 'approved' && decision !== 'corrected')
    || (decision === 'corrected' && !validCorrection)
    || (note != null && typeof note !== 'string')) {
    res.status(400).json({ error: 'Provide an approval or a correction with a value and optional note' });
    return;
  }
  const result = await db.query(`
    INSERT INTO reviews (value_id, decision, corrected_value, note)
    SELECT value.id, $2, $3, $4
    FROM extracted_values value
    JOIN versions version ON version.id=value.version_id
    WHERE value.id::text=$1 AND version.status='extracted'
      AND ($2='corrected' OR value.value IS NOT NULL)
    ON CONFLICT (value_id) DO NOTHING
    RETURNING value_id AS "valueId", decision, corrected_value AS "correctedValue", note
  `, [req.params.id, decision, decision === 'corrected' ? JSON.stringify(correctedValue) : null, note ?? null]);
  if (!result.rowCount) {
    res.status(409).json({ error: 'Only unreviewed extracted values can be reviewed. Gaps require a correction.' });
    return;
  }
  res.status(201).json(result.rows[0]);
});
