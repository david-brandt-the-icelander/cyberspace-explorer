namespace Crumb;

/// <summary>Orders for tomorrow's bread.</summary>
public class Orders
{
    /// <summary>Stores an order and charges the card.</summary>
    /// <param name="cart">What the customer chose, and the pickup time.</param>
    /// <returns>The stored order.</returns>
    /// <exception cref="CardDeclined">The card was refused.</exception>
    [HttpPost]
    public Order CreateOrder(Cart cart) => Store(cart);

    /// <summary>Tells the customer that the order can be fetched.</summary>
    /// <remarks>Sent once, when the baker marks the order ready.</remarks>
    public void MarkReady(Order order) {}

    // not a doc comment
    public Order Store(Cart cart) => null;
}
