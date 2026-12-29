# Import all models so SQLAlchemy metadata is fully populated
# and Alembic can discover them for autogenerate.

from src.models.reference import (  # noqa: F401
    Addresses,
    BankRequisites,
    CompanyTypes,
    DeliveryTypes,
    DocumentTemplates,
    Images,
    MeasurementUnits,
    PaymentTypes,
    Roles,
    Sellers,
    Sizes,
    Teams,
)
from src.models.user import Contracts, Users  # noqa: F401
from src.models.company import Companies  # noqa: F401
from src.models.product import Categories, Gallery, PriceMultipliers, Prices, Products  # noqa: F401
from src.models.cart import Cart, CartItemProducts, CartItems  # noqa: F401
from src.models.payment import Payments  # noqa: F401
from src.models.delivery import Deliveries  # noqa: F401
from src.models.order import Comments, OrderNumbers, OrderPaths, Orders, SuperOrders  # noqa: F401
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
