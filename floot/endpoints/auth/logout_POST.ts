import {requireGatewayOrigin} from '../../helpers/gatewayPolicy';
import {gatewayFailure} from '../../helpers/gatewayResponse';
// adapt this to your database schema
import { db } from "../../helpers/db";
import {
  getServerSessionOrThrow,
  clearServerSession,
  NotAuthenticatedError,
} from "../../helpers/getSetServerSession";
import superjson from "superjson";

export async function handle(request: Request) {
  try {
    requireGatewayOrigin(request);
    // Get the current session
    const session = await getServerSessionOrThrow(request);

    // Delete the session from the database
    await db.deleteFrom("sessions").where("id", "=", session.id).execute();

    // Create response with success message
    const response = new Response(
      superjson.stringify({
        success: true,
        message: "Logged out successfully",
      }),
      {
        headers: {
          "Content-Type": "application/json",
        },
      }
    );

    clearServerSession(response);

    return response;
  } catch (error) {
    if(error instanceof Error&&error.name==='GatewayAccessError')return gatewayFailure(error);
    if (error instanceof NotAuthenticatedError) {
      const response = new Response(
        superjson.stringify({ success: true, message: "Logged out successfully" }),
        { headers: { "Content-Type": "application/json" } }
      );
      clearServerSession(response);
      return response;
    }
    console.error("Logout error:", error);
    return new Response(
      superjson.stringify({
        error: "Logout failed",
        message: error instanceof Error ? error.message : "Unknown error",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
        },
      }
    );
  }
}

