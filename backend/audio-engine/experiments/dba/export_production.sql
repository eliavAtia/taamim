SELECT COALESCE(json_object_agg(t.id, json_build_object(
    'recordingId', r.id,
    'referenceTonicF0', r.tonic_f0,
    'referenceContour', r.pitch_data_json::json
)), '{}'::json)
FROM taamim t
JOIN reference_recordings r ON r.id = t.taam_sound_id
WHERE t.id IN (
    'seed-taam-shnei-gerishin', 'seed-taam-zaqef-qaton', 'seed-taam-talsha',
    'seed-taam-sof-pasuk', 'seed-taam-revia'
);
