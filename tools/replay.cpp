// Reads commands on stdin and prints what the real C++ engine does.
//   S <id> <B|S> <price> <qty>   submit a limit order -> "T agg res price qty" per trade
//   C <id>                       cancel               -> "C 1" or "C 0"
// At EOF prints "BEST <bestBid> <bestAsk> <resting order count>" (0 when a side is empty).
#include "MatchingEngine.hpp"

#include <iostream>
#include <limits>
#include <string>

int main() {
    hft::MatchingEngine engine;
    std::string cmd;
    while (std::cin >> cmd) {
        if (cmd == "S") {
            unsigned long long id, qty;
            long long price;
            char side;
            std::cin >> id >> side >> price >> qty;
            const auto trades = engine.submitLimitOrder(
                id, side == 'B' ? hft::Side::Buy : hft::Side::Sell, price, qty);
            for (const auto& t : trades) {
                std::cout << "T " << t.aggressive_order_id << ' ' << t.resting_order_id << ' '
                          << t.price << ' ' << t.quantity << '\n';
            }
        } else if (cmd == "C") {
            unsigned long long id;
            std::cin >> id;
            std::cout << "C " << (engine.cancel(id) ? 1 : 0) << '\n';
        }
    }
    const auto& book = engine.book();
    const hft::Price bid = book.bestBid() == std::numeric_limits<hft::Price>::min() ? 0 : book.bestBid();
    const hft::Price ask = book.bestAsk() == std::numeric_limits<hft::Price>::max() ? 0 : book.bestAsk();
    std::cout << "BEST " << bid << ' ' << ask << ' ' << book.order_count() << '\n';
    return 0;
}
