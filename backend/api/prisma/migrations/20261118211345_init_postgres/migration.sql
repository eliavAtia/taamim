-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "avatar_url" TEXT,
    "total_xp" INTEGER NOT NULL DEFAULT 0,
    "league_tier" TEXT NOT NULL DEFAULT 'BRONZE',
    "hearts" INTEGER NOT NULL DEFAULT 5,
    "last_heart_refill" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "streak_count" INTEGER NOT NULL DEFAULT 0,
    "longest_streak" INTEGER NOT NULL DEFAULT 0,
    "last_active_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "taamim" (
    "id" TEXT NOT NULL,
    "name_hebrew" TEXT NOT NULL,
    "name_english" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unicode_symbol" TEXT NOT NULL,
    "unicode_hex" TEXT NOT NULL,
    "description_hebrew" TEXT NOT NULL,
    "sample_verse_hebrew" TEXT,
    "symbol_image_url" TEXT,
    "word_image_url" TEXT,
    "order_index" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "taam_sound_id" TEXT,

    CONSTRAINT "taamim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cantors" (
    "id" TEXT NOT NULL,
    "name_hebrew" TEXT NOT NULL,
    "tradition" TEXT NOT NULL DEFAULT 'MOROCCAN_GENERAL',
    "bio_hebrew" TEXT,
    "avatar_url" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cantors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reference_recordings" (
    "id" TEXT NOT NULL,
    "taam_id" TEXT NOT NULL,
    "cantor_id" TEXT NOT NULL,
    "audio_url" TEXT NOT NULL,
    "storage_path" TEXT,
    "recording_type" TEXT NOT NULL DEFAULT 'TAAM_SAMPLE',
    "duration_ms" INTEGER NOT NULL,
    "sample_rate" INTEGER NOT NULL DEFAULT 22050,
    "tonic_f0" DOUBLE PRECISION NOT NULL,
    "pitch_data_json" TEXT NOT NULL,
    "is_verified" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reference_recordings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_units" (
    "id" TEXT NOT NULL,
    "title_hebrew" TEXT NOT NULL,
    "description_hebrew" TEXT,
    "order_index" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lessons" (
    "id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "title_hebrew" TEXT NOT NULL,
    "order_index" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_items" (
    "id" TEXT NOT NULL,
    "lesson_id" TEXT NOT NULL,
    "taam_id" TEXT,
    "reference_recording_id" TEXT,
    "type" TEXT NOT NULL,
    "prompt_hebrew" TEXT NOT NULL,
    "order_index" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "lesson_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_practice_attempts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "reference_recording_id" TEXT NOT NULL,
    "recording_url" TEXT,
    "user_tonic_f0" DOUBLE PRECISION NOT NULL,
    "dtw_distance" DOUBLE PRECISION NOT NULL,
    "accuracy_score" DOUBLE PRECISION NOT NULL,
    "pitch_accuracy" DOUBLE PRECISION NOT NULL,
    "timing_accuracy" DOUBLE PRECISION NOT NULL,
    "is_passed" BOOLEAN NOT NULL DEFAULT false,
    "feedback_json" TEXT,
    "xp_earned" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_practice_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_progress" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "lesson_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'LOCKED',
    "stars" INTEGER NOT NULL DEFAULT 0,
    "high_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "completed_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_league_history" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "week_start_date" TIMESTAMP(3) NOT NULL,
    "league_tier" TEXT NOT NULL,
    "final_rank" INTEGER NOT NULL,
    "total_xp" INTEGER NOT NULL,
    "is_promoted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_league_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "taamim_taam_sound_id_key" ON "taamim"("taam_sound_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_progress_user_id_lesson_id_key" ON "user_progress"("user_id", "lesson_id");

-- AddForeignKey
ALTER TABLE "taamim" ADD CONSTRAINT "taamim_taam_sound_id_fkey" FOREIGN KEY ("taam_sound_id") REFERENCES "reference_recordings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reference_recordings" ADD CONSTRAINT "reference_recordings_taam_id_fkey" FOREIGN KEY ("taam_id") REFERENCES "taamim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reference_recordings" ADD CONSTRAINT "reference_recordings_cantor_id_fkey" FOREIGN KEY ("cantor_id") REFERENCES "cantors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "course_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_items" ADD CONSTRAINT "lesson_items_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_items" ADD CONSTRAINT "lesson_items_taam_id_fkey" FOREIGN KEY ("taam_id") REFERENCES "taamim"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_items" ADD CONSTRAINT "lesson_items_reference_recording_id_fkey" FOREIGN KEY ("reference_recording_id") REFERENCES "reference_recordings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_practice_attempts" ADD CONSTRAINT "user_practice_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_practice_attempts" ADD CONSTRAINT "user_practice_attempts_reference_recording_id_fkey" FOREIGN KEY ("reference_recording_id") REFERENCES "reference_recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_progress" ADD CONSTRAINT "user_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_progress" ADD CONSTRAINT "user_progress_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_league_history" ADD CONSTRAINT "user_league_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
