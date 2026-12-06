<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::connection($this->getConnection())->table('users', function (Blueprint $table): void {
            $table->string('avatar_url', 512)->nullable()->after('last_name');
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->table('users', function (Blueprint $table): void {
            $table->dropColumn('avatar_url');
        });
    }
};
