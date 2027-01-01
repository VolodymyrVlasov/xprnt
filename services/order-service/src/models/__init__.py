# Import all models so SQLAlchemy metadata is fully populated
# and Alembic can discover them for autogenerate.

from src.models.reference import Roles, Teams  # noqa: F401
from src.models.user import Users  # noqa: F401
from src.models.staff import Branches, Employees, OwnCompanies, RoleRights, Shifts, UserSessions, WorkSchedules  # noqa: F401
from src.models.office import DictionaryRows, ExchangeRates, RateRules  # noqa: F401
from src.models.equipment import Equipment, EquipmentEvents, EquipmentFolders, StoredFiles  # noqa: F401
from src.models.nomenclature import NomGroups, NomItems, NomNodes, NomPrices  # noqa: F401
from src.models.constructor import ConstructorEvents, ConstructorProducts  # noqa: F401
from src.models.client import (  # noqa: F401
    ClientCompanies,
    ClientEvents,
    ClientTabs,
    CompanyMembers,
    ContactPoints,
    Contacts,
)
from src.models.module import FilePrograms, ModuleKeys, Modules, PanelSettings  # noqa: F401
from src.models.order import (  # noqa: F401
    IssuedForms,
    OrderCounters,
    OrderEvents,
    OrderComments,
    OrderItems,
    OrderPayments,
    Orders,
    OrderViews,
)
from src.models.analytics import DashboardViews, RevenuePlans  # noqa: F401
from src.models.acquiring import GatewayRefunds, PaymentLinks  # noqa: F401
from src.models.bank import BankAllocations, BankOperations  # noqa: F401
from src.models.money import CashShifts, MoneyConnections, PaymentRefunds, Receipts  # noqa: F401
from src.models.production import PlanSettings, WorkNorms, WorkPins, WorkTasks  # noqa: F401
from src.models.stock import StockAliases, StockBalances, StockDocs, StockLines, StockPacks, StockRolls  # noqa: F401
from src.models.chat import (  # noqa: F401
    ChatIdentities,
    ChatMessages,
    ChatReads,
    ChatRooms,
    Chats,
    Notifications,
    OrderSends,
    Outbox,
    RoomMessages,
)
from src.models.shipment import Shipments  # noqa: F401
from src.models.contract import ContractAddenda, ContractEvents, Contracts, ContractTemplates, OfferVersions  # noqa: F401
from src.models.merged import SuperOrderEvents, SuperOrderPayments, SuperOrders  # noqa: F401
from src.models.baf import BafImportRows, BafImports, BafLinks, BafOrders, BafRefunds  # noqa: F401
from src.models.design import DesignFiles, Designs, GarmentTemplates  # noqa: F401
from src.models.prepress import ItemChecks, ItemLayouts  # noqa: F401
from src.models.distribution import FundDistributions, FundObligations  # noqa: F401
