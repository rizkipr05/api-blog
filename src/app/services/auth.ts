import {getPool} from "../../config/db";
import {RowDataPacket} from "mysql2";

const getUserIdFromToken = async (token: string): Promise<number | null> => {
    const [rows] = await getPool().query<RowDataPacket[]>(
        'SELECT id FROM user WHERE auth_token = ?',
        [token]
    );
    if (rows.length === 0) {
        return null;
    }
    return rows[0].id as number;
};

export {getUserIdFromToken};
