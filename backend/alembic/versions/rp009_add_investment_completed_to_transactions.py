"""Add investment_completed to transactions

Revision ID: rp009
Revises: rp008
Create Date: 2026-11-24 00:00:00.000009

"""
from alembic import op
import sqlalchemy as sa

revision = 'rp009'
down_revision = 'rp008'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'transactions',
        sa.Column('investment_completed', sa.Boolean(), nullable=False, server_default='false')
    )


def downgrade():
    op.drop_column('transactions', 'investment_completed')
