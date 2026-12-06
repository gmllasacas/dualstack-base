<?php

use App\Database\PortableSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $schema = Schema::connection($this->getConnection());
        $driver = $schema->getConnection()->getDriverName();

        $schema->create('configurations', function (Blueprint $table) use ($driver): void {
            $table->uuid('id')->primary();
            $table->string('key', 100);
            $table->text('value')->nullable();
            $table->string('value_type', 20)->default('string');
            $table->string('group', 50)->default('general');
            $table->string('description', 255)->nullable();
            $table->boolean('is_public')->default(false);
            $table->uuid('updated_by')->nullable();
            PortableSchema::timestamp($table, 'created_at', $driver);
            PortableSchema::timestamp($table, 'updated_at', $driver);

            $table->unique('key', 'UQ_configurations_key');
            $table->index('group', 'IDX_configurations_group');
            $table->foreign('updated_by', 'FK_configurations_updated_by')
                ->references('id')
                ->on('users')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::connection($this->getConnection())->dropIfExists('configurations');
    }
};
